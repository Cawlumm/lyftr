package routes

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"math/rand/v2"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/iotest"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/seed"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

func newPhotoAPI(t *testing.T, set func(*config.Config)) *api {
	t.Helper()
	return newSyncAPI(t, func(c *config.Config) {
		c.PhonePhotos = true
		if set != nil {
			set(c)
		}
	})
}

func photoID(n int) string { return fmt.Sprintf("%032x", n) }

// putPhoto sends a file as the phone does.
func (a *api) putPhoto(token, id string, file []byte) *httptest.ResponseRecorder {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("photo", "photo.jpg")
	if err != nil {
		a.t.Fatal(err)
	}
	_, _ = part.Write(file)
	form.Close()
	r := httptest.NewRequest("PUT", "/api/v1/phone-photos/"+id, &body)
	r.Header.Set("Authorization", "Bearer "+token)
	r.Header.Set("Content-Type", form.FormDataContentType())
	w := httptest.NewRecorder()
	a.r.ServeHTTP(w, r)
	return w
}

func (a *api) getPhoto(token, path string) *httptest.ResponseRecorder {
	return a.raw("GET", "/api/v1/phone-photos/"+path, "10.0.0.9:1", map[string]string{"Authorization": "Bearer " + token}, "")
}

func (a *api) photoIDs(token string) string {
	code, body := a.do("GET", "/api/v1/phone-photos", token, nil)
	if code != 200 {
		a.t.Fatal(code, body)
	}
	return fmt.Sprint(data(body)["ids"])
}

func wantAnswer(t *testing.T, w *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	if w.Code != status || !strings.Contains(w.Body.String(), code) {
		t.Fatalf("= %d %s, want %d %s", w.Code, w.Body, status, code)
	}
}

func picture(w, h int, at func(x, y int) color.RGBA) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetRGBA(x, y, at(x, y))
		}
	}
	return img
}

func asJPEG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func plain(c color.RGBA) func(int, int) color.RGBA { return func(int, int) color.RGBA { return c } }

var red, blue = color.RGBA{220, 0, 0, 255}, color.RGBA{0, 0, 220, 255}

func noise(int, int) color.RGBA {
	n := rand.Uint32()
	return color.RGBA{byte(n), byte(n >> 8), byte(n >> 16), 255}
}

func TestPhonePhotosAreAbsentOrStayAsTheSwitchesSay(t *testing.T) {
	a := newSyncAPI(t, nil)
	token, _ := a.register("a@example.com")
	file := asJPEG(t, picture(40, 40, plain(red)))
	if w := a.putPhoto(token, photoID(1), file); w.Code != 404 {
		t.Fatalf("put while off = %d %s", w.Code, w.Body)
	}
	_, info := a.do("GET", "/api/v1/info", "", nil)
	if _, there := data(info)["phone_photos"]; there {
		t.Fatal("advertised while off")
	}
	// Turned on, then off again: what is there can still be listed, read and removed.
	config.C.PhonePhotos = true
	on := &api{t: t, r: gin.New()}
	Setup(on.r, controllers.NewHandler(stores.New(db.DB)))
	if w := on.putPhoto(token, photoID(1), file); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if _, info := on.do("GET", "/api/v1/info", "", nil); data(info)["phone_photos"] != true {
		t.Fatal("not advertised while on")
	}
	if got := a.photoIDs(token); got != "["+photoID(1)+"]" {
		t.Fatal(got)
	}
	if w := a.getPhoto(token, photoID(1)); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if code, body := a.do("DELETE", "/api/v1/phone-photos/"+photoID(1), token, nil); code != 200 || data(body)["deleted"] != true {
		t.Fatal(code, body)
	}
	if got := a.photoIDs(token); got != "[]" {
		t.Fatal(got)
	}
	if _, info := newAPI(t).do("GET", "/api/v1/phone-photos", "", nil); info["data"] != nil {
		t.Fatal("there without PHONE_SYNC")
	}
}

func TestPhonePhotosKeepAccountsApart(t *testing.T) {
	a := newPhotoAPI(t, nil)
	one, _ := a.register("one@example.com")
	two, _ := a.register("two@example.com")
	w := a.putPhoto(one, photoID(1), asJPEG(t, picture(400, 300, plain(red))))
	if w.Code != 200 || !strings.Contains(w.Body.String(), photoID(1)) {
		t.Fatal(w.Code, w.Body)
	}
	full := a.getPhoto(one, photoID(1))
	thumb := a.getPhoto(one, photoID(1)+"?size=thumb")
	if full.Code != 200 || full.Header().Get("Content-Type") != "image/jpeg" || full.Header().Get("Cache-Control") != "no-store" ||
		thumb.Body.Len() >= full.Body.Len() {
		t.Fatal(full.Code, full.Header(), full.Body.Len(), thumb.Body.Len())
	}

	for _, path := range []string{photoID(1), photoID(1) + "?size=thumb"} {
		wantAnswer(t, a.getPhoto(two, path), 404, "PHOTO_NOT_FOUND")
	}
	if got := a.photoIDs(two); got != "[]" {
		t.Fatal(got)
	}
	// The same id under the second account is another photo.
	if w := a.putPhoto(two, photoID(1), asJPEG(t, picture(300, 400, plain(blue)))); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if !bytes.Equal(a.getPhoto(one, photoID(1)).Body.Bytes(), full.Body.Bytes()) || bytes.Equal(a.getPhoto(two, photoID(1)).Body.Bytes(), full.Body.Bytes()) {
		t.Fatal("one account's photo took the other's place")
	}
	if code, _ := a.do("DELETE", "/api/v1/phone-photos/"+photoID(1), two, nil); code != 200 {
		t.Fatal(code)
	}
	if !bytes.Equal(a.getPhoto(one, photoID(1)).Body.Bytes(), full.Body.Bytes()) {
		t.Fatal("removed by the other account")
	}
	for _, w := range []*httptest.ResponseRecorder{a.getPhoto("", photoID(1)), a.putPhoto("", photoID(2), nil)} {
		if w.Code != 401 {
			t.Fatalf("without a token = %d", w.Code)
		}
	}
}

// exifSegment says Orientation 6 and names a camera and a place.
func exifSegment() []byte {
	le := binary.LittleEndian
	tiff := le.AppendUint32([]byte("II*\x00"), 8)
	const ifd0, entries = 8, 3
	makeAt := ifd0 + 2 + 12*entries + 4
	gpsAt := makeAt + len("SECRETMAKE\x00")
	datumAt := gpsAt + 2 + 12 + 4
	entry := func(tag, kind uint16, count, value uint32) {
		tiff = le.AppendUint16(le.AppendUint16(tiff, tag), kind)
		tiff = le.AppendUint32(le.AppendUint32(tiff, count), value)
	}
	tiff = le.AppendUint16(tiff, entries)
	entry(0x010F, 2, uint32(len("SECRETMAKE\x00")), uint32(makeAt))
	entry(0x0112, 3, 1, 6)
	entry(0x8825, 4, 1, uint32(gpsAt))
	tiff = append(le.AppendUint32(tiff, 0), "SECRETMAKE\x00"...)
	tiff = le.AppendUint16(tiff, 1)
	entry(0x0012, 2, uint32(len("SECRETGPS\x00")), uint32(datumAt)) // GPSMapDatum
	tiff = append(le.AppendUint32(tiff, 0), "SECRETGPS\x00"...)
	return segment(0xE1, append([]byte("Exif\x00\x00"), tiff...))
}

func segment(marker byte, body []byte) []byte {
	return append(binary.BigEndian.AppendUint16([]byte{0xFF, marker}, uint16(len(body)+2)), body...)
}

func TestPhonePhotosKeepNothingButThePicture(t *testing.T) {
	a := newPhotoAPI(t, nil)
	token, _ := a.register("a@example.com")
	// Lying on its side: the left half is the top.
	src := asJPEG(t, picture(400, 200, func(x, _ int) color.RGBA {
		if x < 200 {
			return red
		}
		return blue
	}))
	file := append([]byte{0xFF, 0xD8}, exifSegment()...)
	file = append(file, segment(0xE1, []byte("http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>SECRETXMP</x:xmpmeta>"))...)
	file = append(file, segment(0xFE, []byte("SECRETCOMMENT"))...)
	file = append(file, src[2:]...)
	if w := a.putPhoto(token, photoID(1), file); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}

	var full, thumb []byte
	if err := db.DB.QueryRow(`SELECT body, thumb FROM phone_photos`).Scan(&full, &thumb); err != nil {
		t.Fatal(err)
	}
	for name, stored := range map[string][]byte{"full": full, "thumb": thumb} {
		for _, mark := range []string{"SECRET", "Exif", "adobe", "xmpmeta", "II*\x00", "\xFF\xE1", "\xFF\xFE"} {
			if bytes.Contains(stored, []byte(mark)) {
				t.Errorf("%s holds %q", name, mark)
			}
		}
		img, err := jpeg.Decode(bytes.NewReader(stored))
		if err != nil {
			t.Fatal(err)
		}
		b := img.Bounds()
		top, _, _, _ := img.At(b.Dx()/2, b.Dy()/8).RGBA()
		_, _, bottom, _ := img.At(b.Dx()/2, b.Dy()*7/8).RGBA()
		if b.Dx() >= b.Dy() || top < 0x8000 || bottom < 0x8000 {
			t.Errorf("%s does not stand upright: %v, top red %x, bottom blue %x", name, b, top, bottom)
		}
	}
}

// bomb is a PNG of a few bytes that says it is 30,000 pixels square.
func bomb(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, picture(1, 1, plain(red))); err != nil {
		t.Fatal(err)
	}
	p := b.Bytes()
	binary.BigEndian.PutUint32(p[16:], 30000)
	binary.BigEndian.PutUint32(p[20:], 30000)
	binary.BigEndian.PutUint32(p[29:], crc32.ChecksumIEEE(p[12:29]))
	return p
}

func TestPhonePhotosRefuseWhatTheyCannotKeep(t *testing.T) {
	a := newPhotoAPI(t, func(c *config.Config) { c.PhotoUploadDailyLimit = 4 })
	token, _ := a.register("a@example.com")
	for name, c := range map[string]struct {
		file   []byte
		status int
		code   string
	}{
		"bomb":            {bomb(t), 413, "PHOTO_TOO_LARGE"},
		"too many pixels": {asJPEG(t, picture(2000, 1600, plain(red))), 413, "PHOTO_TOO_LARGE"},
		"a long strip":    {asJPEG(t, picture(5000, 100, plain(red))), 413, "PHOTO_TOO_LARGE"},
		"too many bytes":  {make([]byte, 2<<20), 413, "PHOTO_TOO_LARGE"},
		"not a picture":   {[]byte("<svg onload=alert(1)>"), 422, "PHOTO_INVALID"},
		"empty":           {nil, 422, "PHOTO_INVALID"},
	} {
		t.Run(name, func(t *testing.T) { wantAnswer(t, a.putPhoto(token, photoID(9), c.file), c.status, c.code) })
	}
	wantAnswer(t, a.putPhoto(token, "nonsense", asJPEG(t, picture(9, 9, plain(red)))), 422, "PHOTO_INVALID")
	if code, body := a.do("PUT", "/api/v1/phone-photos/"+photoID(9), token, map[string]string{"photo": "x"}); code != 422 {
		t.Fatal(code, body)
	}

	// None of those were counted, and a repeat is not either. Of four a day two may come at once.
	file := asJPEG(t, picture(40, 40, plain(red)))
	for _, id := range []int{1, 1, 1, 2, 2} {
		if w := a.putPhoto(token, photoID(id), file); w.Code != 200 {
			t.Fatal(id, w.Code, w.Body)
		}
	}
	w := a.putPhoto(token, photoID(3), file)
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatal(w.Code, w.Body)
	}
	if w := a.putPhoto(token, photoID(1), file); w.Code != 200 {
		t.Fatalf("a repeat after the day's limit = %d", w.Code)
	}
}

// A photo of noise at the largest size kept is over MaxStored at the usual quality: it is kept at a lower one.
// A phone gives up for good on a photo that is called invalid, so one that only half arrived is not.
func TestPhonePhotosHalfArrivedAreAskedForAgain(t *testing.T) {
	a := newPhotoAPI(t, nil)
	token, _ := a.register("a@example.com")
	file := asJPEG(t, picture(400, 400, noise))
	for name, how := range map[string]error{"too slow": os.ErrDeadlineExceeded, "cut off": io.ErrUnexpectedEOF, "the connection ended": io.EOF} {
		t.Run(name, func(t *testing.T) {
			var body bytes.Buffer
			form := multipart.NewWriter(&body)
			part, _ := form.CreateFormFile("photo", "photo.jpg")
			_, _ = part.Write(file[:len(file)/2])
			r := httptest.NewRequest("PUT", "/api/v1/phone-photos/"+photoID(1), io.MultiReader(&body, iotest.ErrReader(how)))
			r.Header.Set("Authorization", "Bearer "+token)
			r.Header.Set("Content-Type", form.FormDataContentType())
			w := httptest.NewRecorder()
			a.r.ServeHTTP(w, r)
			wantAnswer(t, w, 503, "PHOTO_BUSY")
		})
	}
	if w := a.putPhoto(token, photoID(1), file); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
}

func TestPhonePhotosAreMadeToFit(t *testing.T) {
	a := newPhotoAPI(t, nil)
	token, _ := a.register("a@example.com")
	// Grey noise: dear to store at a high quality, cheap to send at a low one.
	src := picture(1600, 1200, func(int, int) color.RGBA {
		v := byte(rand.Uint32())
		return color.RGBA{v, v, v, 255}
	})
	var file bytes.Buffer
	if err := jpeg.Encode(&file, src, &jpeg.Options{Quality: 70}); err != nil {
		t.Fatal(err)
	}
	if file.Len() >= 2<<20 {
		t.Fatal("the upload is too large for the test:", file.Len())
	}
	if w := a.putPhoto(token, photoID(1), file.Bytes()); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if n := a.getPhoto(token, photoID(1)).Body.Len(); n > phonephotos.MaxStored || n < 100<<10 {
		t.Fatalf("stored %d bytes", n)
	}
}

func TestPhonePhotosHaveAMost(t *testing.T) {
	a := newPhotoAPI(t, nil)
	token, _ := a.register("a@example.com")
	file := asJPEG(t, picture(40, 40, plain(red)))
	for n := range phonephotos.MaxPhotos {
		if w := a.putPhoto(token, photoID(n), file); w.Code != 200 {
			t.Fatal(n, w.Code, w.Body)
		}
	}
	w := a.putPhoto(token, photoID(phonephotos.MaxPhotos), file)
	wantAnswer(t, w, 409, "PHOTO_LIMIT")
	if !strings.Contains(w.Body.String(), `"max":200`) {
		t.Fatal(w.Body)
	}
}

// A phone that was set up anew fetches both renditions of every photo at once.
func TestPhonePhotosCanAllBeFetchedAtOnce(t *testing.T) {
	a := newPhotoAPI(t, nil)
	token, _ := a.register("a@example.com")
	for n := range 2 * phonephotos.MaxPhotos {
		if code := a.getPhoto(token, photoID(n%phonephotos.MaxPhotos)).Code; code != 404 {
			t.Fatalf("fetch %d = %d", n, code)
		}
	}
}

func TestPhonePhotosGoWithTheAccountAndInItsExport(t *testing.T) {
	a := newPhotoAPI(t, nil)
	token, _ := a.register("a@example.com")
	if _, body := a.do("GET", "/api/v1/export", token, nil); body["phone_photos"] != nil {
		t.Fatal("named although there are none")
	}
	if w := a.putPhoto(token, photoID(7), asJPEG(t, picture(40, 40, plain(red)))); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if code, body := a.do("DELETE", "/api/v1/me", token, map[string]string{"current_password": "password123"}); code != 200 {
		t.Fatal(code, body)
	}
	var n int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM phone_photos`).Scan(&n); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	if w := a.putPhoto(token, photoID(8), asJPEG(t, picture(40, 40, plain(red)))); w.Code != 401 {
		t.Fatalf("a deleted account put a photo: %d", w.Code)
	}
}

// Only a server for phones only exports from what the phones sent.
func TestTheExportOfAServerForPhonesOnlyHoldsThePhotos(t *testing.T) {
	a := newPhonesAPI(t)
	config.C.PhonePhotos = true
	st := stores.New(db.DB)
	a.r = gin.New()
	Setup(a.r, controllers.NewPhones(st.Accounts, st.Sync, st.PhonePhotos))
	token, _ := a.register("a@example.com")
	if _, body := a.do("GET", "/api/v1/export", token, nil); body["phone_photos"] != nil {
		t.Fatal("named although there are none")
	}
	if w := a.putPhoto(token, photoID(7), asJPEG(t, picture(40, 40, plain(red)))); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	code, body := a.do("GET", "/api/v1/export", token, nil)
	photos, _ := body["phone_photos"].([]any)
	if code != 200 || len(photos) != 1 {
		t.Fatal(code, body)
	}
	got := photos[0].(map[string]any)
	jpg, err := base64.StdEncoding.DecodeString(got["jpeg_base64"].(string))
	if got["id"] != photoID(7) || err != nil || !bytes.Equal(jpg, a.getPhoto(token, photoID(7)).Body.Bytes()) {
		t.Fatal(got["id"], err)
	}
}

func TestTheDemoAccountHasNoPhonePhotos(t *testing.T) {
	a := newPhotoAPI(t, func(c *config.Config) { c.DemoMode = true })
	seed.DemoUser(db.DB)
	code, body := a.do("POST", "/api/v1/auth/login", "", map[string]string{"email": config.DemoEmail, "password": seed.DemoPassword})
	if code != 200 {
		t.Fatal(code, body)
	}
	token := data(body)["token"].(string)
	wantAnswer(t, a.putPhoto(token, photoID(1), asJPEG(t, picture(9, 9, plain(red)))), 403, "DEMO_ACCOUNT_PROTECTED")
	wantAnswer(t, a.getPhoto(token, photoID(1)), 403, "DEMO_ACCOUNT_PROTECTED")
	if code, _ := a.do("GET", "/api/v1/phone-photos", token, nil); code != 403 {
		t.Fatal(code)
	}
}
