package stores

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	_ "golang.org/x/image/webp"
	"image"
	"image/color"
	"image/jpeg"
	_ "image/png" // a catalog may serve either
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	xdraw "golang.org/x/image/draw"
)

// Exercise thumbnails, made once from oedb's full image and kept on disk next to the database.
//
// Only a server with its own OEDB_CATALOG_URLS fetches any: the built-in list has no pictures.
//
// oedb publishes one rendition per image (about 750x500, 55-100 KB) as a static file. Every
// list row drew that at 44-56 px, so a 50-row page cost about 3 MB from a third-party origin. Other trackers answer the same problem the same way: the server
// makes small/medium thumbnails and the app asks for those.
const (
	// ThumbEdge is the shorter side of a thumbnail in pixels: the 56 px hero tile at 3x is 168.
	ThumbEdge = 192
	// maxSourcePixels refuses a decompression bomb before decoding it: a real oedb image is
	// ~0.4 MP, and four concurrent decodes at this cap stay under ~100 MB on a Pi.
	maxSourcePixels = 5_000_000
	maxSourceBytes  = 10 << 20
	thumbQuality    = 80
	// A source over this many pixels is halved before the final resampling (halve).
	halveAbove = 8_000_000
	// Concurrent oedb fetches. A first visit to a list asks for up to 50 at once; the Pi
	// should not decode 50 JPEGs together, and the image host should not see a burst from one IP.
	maxThumbFetches = 4
)

var (
	// ErrThumbUnknown: the id is not an image of any exercise this server holds, or there is no
	// catalog to fetch it from. The endpoint is public (an <img> cannot send a bearer token), so it must not proxy arbitrary ids.
	ErrThumbUnknown = errors.New("unknown exercise image")
	// ErrThumbUpstream: no image host could be reached or sent something that is not an image.
	ErrThumbUpstream = errors.New("could not fetch exercise image")

	imageIDPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

type ThumbStore struct {
	db    *sql.DB
	dir   string
	bases []string
	http  *http.Client
	sem   chan struct{}

	mu    sync.Mutex
	locks map[string]*sync.Mutex
}

// NewThumbStore keeps thumbnails in dir and fetches originals from the stored image_url when
// it is on a catalog base's host, then from each catalog base (the OEDB_CATALOG_URLS entries)
// by file name. The second route is for a backend that reaches the image host by another name
// than the browser does (the e2e stack's compose service), and for rows still holding a
// retired API URL.
func NewThumbStore(db *sql.DB, dir string, catalogBases []string) *ThumbStore {
	bases := make([]string, 0, len(catalogBases))
	for _, b := range catalogBases {
		if b = strings.TrimRight(strings.TrimSpace(b), "/"); b != "" {
			bases = append(bases, b)
		}
	}
	return &ThumbStore{
		db:    db,
		dir:   dir,
		bases: bases,
		// Never zero: a black-holed host must not pin a request goroutine forever. No redirects:
		// the only hosts this ever talks to are the stored catalog URL and the configured bases.
		http: &http.Client{
			Timeout:       15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		sem:   make(chan struct{}, maxThumbFetches),
		locks: map[string]*sync.Mutex{},
	}
}

// Path returns the file holding the thumbnail for oedb image id, making it first if needed.
func (s *ThumbStore) Path(ctx context.Context, id string) (string, error) {
	if !imageIDPattern.MatchString(id) {
		return "", ErrThumbUnknown
	}
	path := filepath.Join(s.dir, id+".jpg")
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	stored, known, err := s.known(id)
	if err != nil {
		return "", err
	}
	if !known {
		return "", ErrThumbUnknown
	}

	// One fetch per id: a list that shows the same exercise twice must not fetch it twice.
	lock := s.lockFor(id)
	lock.Lock()
	defer lock.Unlock()
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	select {
	case s.sem <- struct{}{}:
		defer func() { <-s.sem }()
	case <-ctx.Done():
		return "", ctx.Err()
	}
	if err := s.make(ctx, id, stored, path); err != nil {
		return "", err
	}
	return path, nil
}

// imageExts are the extensions a published image may carry; a legacy row has none.
var imageExts = []string{"jpg", "jpeg", "png", "webp"}

// known reports whether id is the image of a catalog exercise, and returns that row's stored
// image_url. A catalog image_url ends in /images/<id>.<ext> (the static snapshot) or
// /images/<id> (rows written from the retired API, until their next sync).
func (s *ThumbStore) known(id string) (string, bool, error) {
	clauses := []string{"image_url LIKE ?"}
	args := []any{"%/images/" + id}
	for _, ext := range imageExts {
		clauses = append(clauses, "image_url LIKE ?")
		args = append(args, "%/images/"+id+"."+ext)
	}
	var stored string
	err := s.db.QueryRow(`SELECT image_url FROM exercises WHERE owner_user_id IS NULL AND (`+strings.Join(clauses, " OR ")+`) LIMIT 1`, args...).Scan(&stored)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return stored, err == nil, err
}

// isBaseHost reports whether host serves one of the configured catalog bases. The server
// fetches nothing else, so a catalog that names some other host cannot point it elsewhere.
func (s *ThumbStore) isBaseHost(host string) bool {
	for _, b := range s.bases {
		if u, err := url.Parse(b); err == nil && strings.EqualFold(u.Host, host) {
			return true
		}
	}
	return false
}

// candidates lists where the original may be fetched, in order: the stored URL when it is
// absolute, on a configured base's host and not a retired API path, then each configured
// base by the stored file name (a legacy URL has none, and published files are .jpg).
func (s *ThumbStore) candidates(id, stored string) []string {
	var out []string
	if u, err := url.Parse(stored); err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" &&
		!strings.Contains(u.Path, "/api/v1/images/") && s.isBaseHost(u.Host) {
		out = append(out, stored)
	}
	file := path.Base(stored)
	if i := strings.IndexAny(file, "?#"); i >= 0 {
		file = file[:i]
	}
	if file == id {
		file = id + ".jpg"
	}
	for _, b := range s.bases {
		c := b + "/images/" + file
		if !slices.Contains(out, c) {
			out = append(out, c)
		}
	}
	return out
}

func (s *ThumbStore) lockFor(id string) *sync.Mutex {
	s.mu.Lock()
	defer s.mu.Unlock()
	l, ok := s.locks[id]
	if !ok {
		l = &sync.Mutex{}
		s.locks[id] = l
	}
	return l
}

// fetch downloads one candidate and renders its thumbnail.
func (s *ThumbStore) fetch(ctx context.Context, u string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	res, err := s.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrThumbUpstream, err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w: image host answered %d", ErrThumbUpstream, res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxSourceBytes+1))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrThumbUpstream, err)
	}
	if len(body) > maxSourceBytes {
		return nil, fmt.Errorf("%w: image over %d bytes", ErrThumbUpstream, maxSourceBytes)
	}
	out, err := Thumbnail(body)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrThumbUpstream, err)
	}
	return out, nil
}

func (s *ThumbStore) make(ctx context.Context, id, stored, dest string) error {
	var out []byte
	// Without a catalog of the operator's own there is nowhere to ask: what was made before is still
	// served, and the rest is simply not there.
	err := ErrThumbUnknown
	for _, u := range s.candidates(id, stored) {
		if out, err = s.fetch(ctx, u); err == nil {
			break
		}
		if ctx.Err() != nil {
			return err
		}
	}
	if err != nil {
		return err
	}

	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return err
	}
	// Written whole then renamed, so a reader never serves half a file.
	tmp, err := os.CreateTemp(s.dir, id+".*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(out); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), dest)
}

// Thumbnail scales an encoded image so its shorter side is ThumbEdge (never up) and returns
// it as JPEG. Transparency is flattened onto white, which is what a JPEG cannot hold.
func Thumbnail(src []byte) ([]byte, error) {
	return renderJPEG(src, maxSourcePixels, 0, thumbQuality, 0, func(w, h int) (int, int) {
		short := min(w, h)
		if short > ThumbEdge {
			return w * ThumbEdge / short, h * ThumbEdge / short
		}
		return w, h
	})
}

const (
	qualityStep   = 10
	lowestQuality = 35
)

// errImageTooBig: the header claims more pixels (or a longer side) than the caller allows.
var errImageTooBig = errors.New("image is too large to decode")

// renderJPEG is the one decode-cap-scale-flatten-encode pipeline: thumbnails and uploaded
// photos both go through it. The header is read first (DecodeConfig), so a decompression bomb
// is refused before any pixel is allocated. Re-encoding from pixels is also what drops EXIF
// and every other metadata segment. maxSide of 0 means no per-side cap. maxBytes, if not 0, is the most
// the answer may take: the quality is lowered in steps until it fits.
func renderJPEG(src []byte, maxPixels int64, maxSide, quality, maxBytes int, size func(w, h int) (int, int)) ([]byte, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(src))
	if err != nil {
		return nil, err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > maxPixels ||
		(maxSide > 0 && (cfg.Width > maxSide || cfg.Height > maxSide)) {
		return nil, fmt.Errorf("%w: %dx%d", errImageTooBig, cfg.Width, cfg.Height)
	}
	img, _, err := image.Decode(bytes.NewReader(src))
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	// Re-encoding drops EXIF, orientation included, so a phone photo stored sideways by the
	// camera is turned upright here. Size is chosen on the upright dimensions; the scaled
	// (small) image is the one rotated.
	orient := exifOrientation(src)
	swap := orient >= 5 && orient <= 8
	sw, sh := b.Dx(), b.Dy()
	if swap {
		sw, sh = sh, sw
	}
	w, h := size(sw, sh)
	if swap {
		w, h = h, w
	}
	img = halve(img, max(w, 1), max(h, 1))
	b = img.Bounds()
	dst := image.NewRGBA(image.Rect(0, 0, max(w, 1), max(h, 1)))
	xdraw.Draw(dst, dst.Bounds(), image.NewUniform(color.White), image.Point{}, xdraw.Src)
	if b.Dx() == dst.Bounds().Dx() && b.Dy() == dst.Bounds().Dy() {
		// The kernel at 1:1 changes nothing and would still take its buffer, 80 MB for a 1600 px square.
		xdraw.Draw(dst, dst.Bounds(), img, b.Min, xdraw.Over)
	} else {
		xdraw.CatmullRom.Scale(dst, dst.Bounds(), img, b, xdraw.Over, nil)
	}
	out := orientRGBA(dst, orient)

	var buf bytes.Buffer
	for {
		if err := jpeg.Encode(&buf, out, &jpeg.Options{Quality: quality}); err != nil {
			return nil, err
		}
		if maxBytes == 0 || buf.Len() <= maxBytes {
			return buf.Bytes(), nil
		}
		if quality -= qualityStep; quality < lowestQuality {
			return nil, fmt.Errorf("%w: over %d bytes as a JPEG", errImageTooBig, maxBytes)
		}
		buf.Reset()
	}
}

// halve shrinks a large source by halves while it stays at least w x h. CatmullRom's working
// buffer is 32 bytes for each target column of each source row, over 250 MB for a phone's
// full-size photo; at an exact half ApproxBiLinear averages each 2x2 block and needs none.
func halve(img image.Image, w, h int) image.Image {
	for {
		b := img.Bounds()
		if int64(b.Dx())*int64(b.Dy()) <= halveAbove || b.Dx()/2 < w || b.Dy()/2 < h {
			return img
		}
		half := image.NewRGBA(image.Rect(0, 0, b.Dx()/2, b.Dy()/2))
		xdraw.ApproxBiLinear.Scale(half, half.Bounds(), img, b, xdraw.Src, nil)
		img = half
	}
}

// exifOrientation reads the EXIF Orientation tag (1-8) of a JPEG, or 1 when there is none or
// it cannot be read. Only the APP1 segment and IFD0 are walked; nothing else is trusted.
func exifOrientation(src []byte) int {
	if len(src) < 4 || src[0] != 0xFF || src[1] != 0xD8 {
		return 1
	}
	for i := 2; i+4 <= len(src); {
		if src[i] != 0xFF {
			return 1
		}
		marker := src[i+1]
		if marker == 0xDA || marker == 0xD9 { // start of scan / end of image: no more metadata
			return 1
		}
		n := int(src[i+2])<<8 | int(src[i+3])
		if n < 2 || i+2+n > len(src) {
			return 1
		}
		seg := src[i+4 : i+2+n]
		if marker == 0xE1 && len(seg) > 14 && string(seg[:6]) == "Exif\x00\x00" {
			return tiffOrientation(seg[6:])
		}
		i += 2 + n
	}
	return 1
}

func tiffOrientation(t []byte) int {
	if len(t) < 8 {
		return 1
	}
	var u16 func([]byte) int
	var u32 func([]byte) int
	switch string(t[:2]) {
	case "II":
		u16 = func(b []byte) int { return int(b[0]) | int(b[1])<<8 }
		u32 = func(b []byte) int { return int(b[0]) | int(b[1])<<8 | int(b[2])<<16 | int(b[3])<<24 }
	case "MM":
		u16 = func(b []byte) int { return int(b[0])<<8 | int(b[1]) }
		u32 = func(b []byte) int { return int(b[0])<<24 | int(b[1])<<16 | int(b[2])<<8 | int(b[3]) }
	default:
		return 1
	}
	off := u32(t[4:8])
	if off < 8 || off+2 > len(t) {
		return 1
	}
	count := u16(t[off : off+2])
	for k := 0; k < count; k++ {
		e := off + 2 + 12*k
		if e+12 > len(t) {
			return 1
		}
		if u16(t[e:e+2]) == 0x0112 {
			if v := u16(t[e+8 : e+10]); v >= 1 && v <= 8 {
				return v
			}
			return 1
		}
	}
	return 1
}

// orientRGBA returns src turned upright for an EXIF orientation (2-8 flip and/or rotate;
// 1 and anything else is returned as is).
func orientRGBA(src *image.RGBA, orient int) *image.RGBA {
	if orient < 2 || orient > 8 {
		return src
	}
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	dw, dh := w, h
	if orient >= 5 {
		dw, dh = h, w
	}
	dst := image.NewRGBA(image.Rect(0, 0, dw, dh))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var dx, dy int
			switch orient {
			case 2:
				dx, dy = w-1-x, y
			case 3:
				dx, dy = w-1-x, h-1-y
			case 4:
				dx, dy = x, h-1-y
			case 5:
				dx, dy = y, x
			case 6:
				dx, dy = h-1-y, x
			case 7:
				dx, dy = h-1-y, w-1-x
			case 8:
				dx, dy = y, w-1-x
			}
			si := y*src.Stride + x*4
			di := dy*dst.Stride + dx*4
			copy(dst.Pix[di:di+4], src.Pix[si:si+4])
		}
	}
	return dst
}
