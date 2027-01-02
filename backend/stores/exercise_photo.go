package stores

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	"io"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"runtime/debug"
	"sync"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
)

// A custom exercise has at most one photo: two JPEGs named by a random photo_id, kept beside
// the database so they share its volume and its backups. The id changes on every replace, so
// a client can cache by it forever and a stale copy can never be served for a new photo.
const (
	// MaxPhotoBytes is the largest upload accepted; the route's body cap is the same figure.
	MaxPhotoBytes = 10 << 20
	// maxPhotoPixels and maxPhotoSide refuse an upload from the header alone. The app sends at
	// most PhotoEdge on the long side; the room above that is for a full 24 MP phone photo sent
	// by anything else. The photo's error sentence names this figure.
	maxPhotoPixels = 26_000_000
	maxPhotoSide   = 12_000
	// PhotoEdge is the longest side a stored photo keeps. Never scaled up.
	PhotoEdge    = 1600
	photoQuality = 85
	// maxPhotoWork bounds concurrent decodes. One at the limit takes a few hundred MB, so a
	// second would not fit beside it on a 512 MB or 1 GB machine.
	maxPhotoWork = 1
)

// photoWait is how long an upload waits for its turn to decode. It has to end well inside the
// app's request timeout. A variable so tests need not wait it out.
var photoWait = 10 * time.Second

var (
	// ErrPhotoInvalid: the bytes are not a JPEG, PNG or WebP that decodes.
	ErrPhotoInvalid = errors.New("not a readable photo")
	// ErrPhotoTooLarge: the photo is over the size or pixel limits.
	ErrPhotoTooLarge = errors.New("photo too large")
	// ErrPhotoBusy: other uploads held the decoder for the whole of photoWait.
	ErrPhotoBusy = errors.New("too many photos at once")
	// ErrNoPhoto: the exercise has no photo (or is not one that can have any).
	ErrNoPhoto = errors.New("exercise has no photo")

	photoIDPattern = regexp.MustCompile(`^[0-9a-f]{32}$`)
	photoWork      = make(chan struct{}, maxPhotoWork)
)

// PhotoFiles is the directory of photo files. Paths are only ever built from a photo_id that
// matches photoIDPattern, never from request input.
type PhotoFiles struct {
	mu  sync.RWMutex
	dir string
}

func (p *PhotoFiles) SetDir(dir string) {
	p.mu.Lock()
	p.dir = dir
	p.mu.Unlock()
}

func (p *PhotoFiles) directory() string {
	if p == nil {
		return ""
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.dir
}

// Path is the file for a photo_id, or "" when the id is not one this store issued.
func (p *PhotoFiles) Path(id string, thumb bool) string {
	dir := p.directory()
	if dir == "" || !photoIDPattern.MatchString(id) {
		return ""
	}
	if thumb {
		return filepath.Join(dir, id+"-thumb.jpg")
	}
	return filepath.Join(dir, id+".jpg")
}

// write puts both renditions on disk, each written whole then renamed.
func (p *PhotoFiles) write(id string, full, thumb []byte) error {
	dir := p.directory()
	if dir == "" {
		return errors.New("photo directory is not configured")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for _, f := range []struct {
		path string
		data []byte
	}{{p.Path(id, false), full}, {p.Path(id, true), thumb}} {
		if err := writeFileAtomic(dir, f.path, f.data); err != nil {
			p.Remove(id)
			return err
		}
	}
	return nil
}

func writeFileAtomic(dir, path string, data []byte) error {
	tmp, err := os.CreateTemp(dir, "photo.*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// Spool copies an upload to a file beside the photos, so that one waiting for the decoder holds
// none of it in memory and no system temp directory is needed. The caller reads the file back
// and calls discard.
func (p *PhotoFiles) Spool(r io.Reader) (f *os.File, discard func(), err error) {
	dir := p.directory()
	if dir == "" {
		return nil, nil, errors.New("photo directory is not configured")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, nil, err
	}
	if f, err = os.CreateTemp(dir, "upload.*.tmp"); err != nil {
		return nil, nil, err
	}
	discard = func() {
		f.Close()
		os.Remove(f.Name())
	}
	if _, err = io.Copy(f, r); err == nil {
		_, err = f.Seek(0, io.SeekStart)
	}
	if err != nil {
		discard()
		return nil, nil, err
	}
	return f, discard, nil
}

// Remove deletes both files of a photo, best effort: a leftover file is only wasted disk.
func (p *PhotoFiles) Remove(id string) {
	for _, thumb := range []bool{false, true} {
		path := p.Path(id, thumb)
		if path == "" {
			continue
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			log.Printf("exercise photo: remove %s: %v", id, err)
		}
	}
}

func (p *PhotoFiles) RemoveAll(ids []string) {
	for _, id := range ids {
		p.Remove(id)
	}
}

func newPhotoID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

// photoRules is what one kind of upload may be and become.
type photoRules struct {
	maxBytes  int   // of the upload
	maxPixels int64 // of the picture it holds
	maxSide   int
	maxStored int // of the full JPEG that is kept, 0 for any
	edge      int // the longest side it keeps, 0 for the upload's own
}

var exercisePhotoRules = photoRules{maxBytes: MaxPhotoBytes, maxPixels: maxPhotoPixels, maxSide: maxPhotoSide, edge: PhotoEdge}

// The photos of an account's phones (phonephotos). The server that takes them has 256 MiB, and the phone
// has made each one small before it sends it.
const (
	// MaxPhoneUpload is the largest request; the route's body cap is the same figure.
	MaxPhoneUpload = 2 << 20
	maxPhonePixels = 3_000_000
	// maxPhoneSide refuses a long strip, whose thumbnail would be as long and take the memory of a large photo.
	maxPhoneSide = 4096
)

// They keep the size they come with. Scaling one of 3 megapixels takes 80 MB for the working buffer.
var phonePhotoRules = photoRules{maxBytes: MaxPhoneUpload, maxPixels: maxPhonePixels, maxSide: maxPhoneSide, maxStored: phonephotos.MaxStored}

// PhonePhoto makes both renditions of a photo a phone sent, through the same pipeline, and the same one
// decode at a time, as the photos of exercises on the server.
func PhonePhoto(ctx context.Context, upload io.Reader) (full, thumb []byte, err error) {
	return processPhoto(ctx, upload, phonePhotoRules)
}

// processPhoto re-encodes an upload as a JPEG of at most PhotoEdge on its long side, plus its
// thumbnail. The format is decided by decoding, never by what the client claims. The upload is
// read only once it has its turn, so the ones waiting hold no photo in memory.
func processPhoto(ctx context.Context, upload io.Reader, rules photoRules) (full, thumb []byte, err error) {
	wait := time.NewTimer(photoWait)
	defer wait.Stop()
	select {
	case photoWork <- struct{}{}:
		defer func() { <-photoWork }()
	case <-wait.C:
		return nil, nil, ErrPhotoBusy
	case <-ctx.Done():
		return nil, nil, ErrPhotoBusy
	}
	src, err := io.ReadAll(io.LimitReader(upload, int64(rules.maxBytes)+1))
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %v", ErrPhotoInvalid, err)
	}
	if len(src) > rules.maxBytes {
		return nil, nil, ErrPhotoTooLarge
	}
	// Hand the decode's memory back before the next upload takes its turn: left to the
	// collector's own pace, one large photo's garbage is still there under the next one.
	defer debug.FreeOSMemory()
	full, err = renderJPEG(src, rules.maxPixels/decodeCost(src), rules.maxSide, photoQuality, rules.maxStored, func(w, h int) (int, int) {
		long := max(w, h)
		if rules.edge > 0 && long > rules.edge {
			return w * rules.edge / long, h * rules.edge / long
		}
		return w, h
	})
	switch {
	case errors.Is(err, errImageTooBig):
		return nil, nil, ErrPhotoTooLarge
	case err != nil:
		return nil, nil, fmt.Errorf("%w: %v", ErrPhotoInvalid, err)
	}
	// The thumbnail comes from the scaled photo (at most 2.5 MP), not the original.
	if thumb, err = Thumbnail(full); err != nil {
		return nil, nil, err
	}
	return full, thumb, nil
}

// decodeCost is how many times a camera photo's memory per pixel a file takes to decode, and so
// what its pixel limit is divided by. A progressive JPEG has all its coefficients held at once, a
// 16-bit PNG and a CMYK JPEG carry more per pixel, and a progressive CMYK JPEG does both.
func decodeCost(src []byte) int64 {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(src))
	if err != nil {
		return 1
	}
	switch format {
	case "jpeg":
		cost := int64(1)
		if progressiveJPEG(src) {
			cost *= 2
		}
		if cfg.ColorModel == color.CMYKModel {
			cost *= 2
		}
		return cost
	case "png":
		if cfg.ColorModel == color.RGBA64Model || cfg.ColorModel == color.NRGBA64Model || cfg.ColorModel == color.Gray16Model {
			return 2
		}
	}
	return 1
}

// progressiveJPEG reports whether the frame header the decoder will use is a progressive one.
// It walks the markers as image/jpeg does, skipping stray and fill bytes, so that nothing
// inside a segment or after the image (EXIF, a motion photo's video) is mistaken for it.
func progressiveJPEG(src []byte) bool {
	for i := 2; i+1 < len(src); {
		marker := src[i+1]
		switch {
		case src[i] != 0xFF || marker == 0xFF: // stray or fill byte
			i++
		case marker == 0x00 || (marker >= 0xD0 && marker <= 0xD7): // no length follows
			i += 2
		case marker >= 0xC0 && marker <= 0xC2:
			return marker == 0xC2
		case marker == 0xD9 || i+3 >= len(src):
			return false
		default:
			n := int(src[i+2])<<8 | int(src[i+3])
			if n < 2 {
				return false
			}
			i += 2 + n
		}
	}
	return false
}

// CheckOwned reports ErrExerciseNotFound / ErrNotCustom unless the caller owns the custom exercise.
func (s *ExerciseStore) CheckOwned(userID, id int64) error {
	tx, err := s.db.BeginTx(context.Background(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = owned(tx, userID, id)
	return err
}

// SetPhoto replaces the photo of one of the caller's custom exercises. The previous photo's
// files go only after the new id is committed; the new files go if the commit fails.
func (s *ExerciseStore) SetPhoto(ctx context.Context, userID, id int64, upload io.Reader) (models.Exercise, error) {
	if err := s.CheckOwned(userID, id); err != nil {
		return models.Exercise{}, err
	}
	full, thumb, err := processPhoto(ctx, upload, exercisePhotoRules)
	if err != nil {
		return models.Exercise{}, err
	}
	photoID, err := newPhotoID()
	if err != nil {
		return models.Exercise{}, err
	}
	if err := s.photos.write(photoID, full, thumb); err != nil {
		return models.Exercise{}, fmt.Errorf("store photo: %w", err)
	}
	var old string
	e, err := inTx(s.db, func(tx *sql.Tx) (models.Exercise, error) {
		if _, err := owned(tx, userID, id); err != nil {
			return models.Exercise{}, err
		}
		if old, err = photoIDTx(tx, id); err != nil {
			return models.Exercise{}, err
		}
		if _, err := tx.Exec(`UPDATE exercises SET photo_id = ? WHERE id = ?`, photoID, id); err != nil {
			return models.Exercise{}, err
		}
		return s.getTx(tx, id)
	})
	if err != nil {
		s.photos.Remove(photoID)
		return models.Exercise{}, err
	}
	if old != "" {
		s.photos.Remove(old)
	}
	return e, nil
}

// ClearPhoto removes the photo; an exercise without one is left as it is.
func (s *ExerciseStore) ClearPhoto(userID, id int64) (models.Exercise, error) {
	var old string
	e, err := inTx(s.db, func(tx *sql.Tx) (models.Exercise, error) {
		if _, err := owned(tx, userID, id); err != nil {
			return models.Exercise{}, err
		}
		var err error
		if old, err = photoIDTx(tx, id); err != nil {
			return models.Exercise{}, err
		}
		if _, err := tx.Exec(`UPDATE exercises SET photo_id = NULL WHERE id = ?`, id); err != nil {
			return models.Exercise{}, err
		}
		return s.getTx(tx, id)
	})
	if err != nil {
		return models.Exercise{}, err
	}
	if old != "" {
		s.photos.Remove(old)
	}
	return e, nil
}

func photoIDTx(tx *sql.Tx, id int64) (string, error) {
	var p sql.NullString
	if err := tx.QueryRow(`SELECT photo_id FROM exercises WHERE id = ?`, id).Scan(&p); err != nil {
		return "", err
	}
	return p.String, nil
}

// PhotoFile resolves the file for the caller's own exercise's photo. Another user's custom
// exercise, a catalog row and a missing id all answer ErrExerciseNotFound; a custom exercise
// without a photo answers ErrNoPhoto. photoID is the current id, for the cache header.
func (s *ExerciseStore) PhotoFile(userID, id int64, thumb bool) (path, photoID string, err error) {
	var owner sql.NullInt64
	var p sql.NullString
	err = s.db.QueryRow(`SELECT owner_user_id, photo_id FROM exercises WHERE id = ?`, id).Scan(&owner, &p)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (!owner.Valid || owner.Int64 != userID)) {
		return "", "", ErrExerciseNotFound
	}
	if err != nil {
		return "", "", err
	}
	if p.String == "" {
		return "", "", ErrNoPhoto
	}
	if path = s.photos.Path(p.String, thumb); path == "" {
		return "", "", ErrNoPhoto
	}
	return path, p.String, nil
}

// deletableCustomPhotos lists the photo ids of the user's custom exercises that Delete is
// about to remove (the ones no workout or program still references).
func deletableCustomPhotos(tx *sql.Tx, uid int64) ([]string, error) {
	rows, err := tx.Query(`SELECT photo_id FROM exercises WHERE owner_user_id = ? AND photo_id IS NOT NULL AND photo_id != ''
		AND id NOT IN (SELECT exercise_id FROM workout_exercises)
		AND id NOT IN (SELECT exercise_id FROM program_exercises)`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
