package controllers

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
)

func photoDir() string { return filepath.Dir(th.s.Photos.Path(strings.Repeat("a", 32), false)) }

func photoFiles(t *testing.T) []string {
	t.Helper()
	entries, _ := os.ReadDir(photoDir())
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return names
}

func testJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y += 7 {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 90, 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// withEXIF inserts an APP1 Exif segment carrying a fake GPS tag right after the SOI marker.
func withEXIF(jpg []byte) []byte {
	payload := append([]byte("Exif\x00\x00"), []byte("GPSLatitude=51.5 GPSLongitude=-0.12")...)
	seg := []byte{0xFF, 0xE1, byte((len(payload) + 2) >> 8), byte(len(payload) + 2)}
	out := append([]byte{}, jpg[:2]...)
	out = append(out, seg...)
	out = append(out, payload...)
	return append(out, jpg[2:]...)
}

func uploadPhoto(t *testing.T, uid, exID int64, file []byte, contentType string) (int, map[string]any) {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	if file != nil {
		part, err := mw.CreatePart(map[string][]string{
			"Content-Disposition": {`form-data; name="photo"; filename="p"`},
			"Content-Type":        {contentType},
		})
		if err != nil {
			t.Fatal(err)
		}
		part.Write(file)
	}
	mw.Close()
	c, w := newContext(uid, http.MethodPut, fmt.Sprintf("/api/v1/exercises/%d/photo", exID), nil)
	c.Request.Body = http.NoBody
	c.Request, _ = http.NewRequest(http.MethodPut, c.Request.URL.String(), &body)
	c.Request.Header.Set("Content-Type", mw.FormDataContentType())
	setParam(c, "id", fmt.Sprint(exID))
	th.UploadExercisePhoto(c)
	return w.Code, decodeResponse(t, w)
}

func photoRequest(uid, exID int64, method, query string, h gin.HandlerFunc) *httptest.ResponseRecorder {
	c, w := newContext(uid, method, fmt.Sprintf("/api/v1/exercises/%d/photo%s", exID, query), nil)
	setParam(c, "id", fmt.Sprint(exID))
	h(c)
	return w
}

func newCustomID(t *testing.T, uid int64, name string) int64 {
	t.Helper()
	code, resp := createCustom(t, uid, map[string]any{"name": name, "muscle_group": "chest"})
	if code != http.StatusCreated {
		t.Fatalf("create: %d %v", code, resp)
	}
	return idOf(t, resp)
}

func photoIDOf(resp map[string]any) string {
	s, _ := resp["data"].(map[string]any)["photo_id"].(string)
	return s
}

func TestUploadPhoto_StoresJPEGWithoutEXIF(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	src := withEXIF(testJPEG(t, 2000, 1000))
	if !bytes.Contains(src, []byte("GPSLatitude")) {
		t.Fatal("fixture has no EXIF")
	}
	// The part's Content-Type is a lie; the bytes decide.
	code, resp := uploadPhoto(t, uid, ex, src, "text/plain")
	if code != http.StatusOK {
		t.Fatalf("status %d: %v", code, resp)
	}
	id := photoIDOf(resp)
	if len(id) != 32 {
		t.Fatalf("photo_id = %q", id)
	}
	stored, err := os.ReadFile(th.s.Photos.Path(id, false))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(stored, []byte("Exif")) || bytes.Contains(stored, []byte("GPS")) || bytes.Contains(stored, []byte{0xFF, 0xE1}) {
		t.Error("stored photo still carries EXIF/APP1")
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(stored))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Width != 1600 || cfg.Height != 800 {
		t.Errorf("stored size %dx%d, want 1600x800", cfg.Width, cfg.Height)
	}
	thumb, err := os.ReadFile(th.s.Photos.Path(id, true))
	if err != nil {
		t.Fatal(err)
	}
	tc, err := jpeg.DecodeConfig(bytes.NewReader(thumb))
	if err != nil || min(tc.Width, tc.Height) != 192 {
		t.Errorf("thumb %v %v, want short side 192", tc, err)
	}
}

func TestUploadPhoto_NeverScalesUpAndAcceptsPNG(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	img := image.NewNRGBA(image.Rect(0, 0, 300, 200)) // fully transparent
	var buf bytes.Buffer
	png.Encode(&buf, img)
	code, resp := uploadPhoto(t, uid, ex, buf.Bytes(), "image/png")
	if code != http.StatusOK {
		t.Fatalf("status %d: %v", code, resp)
	}
	stored, _ := os.ReadFile(th.s.Photos.Path(photoIDOf(resp), false))
	decoded, err := jpeg.Decode(bytes.NewReader(stored))
	if err != nil || decoded.Bounds().Dx() != 300 || decoded.Bounds().Dy() != 200 {
		t.Fatalf("decoded %v %v", decoded, err)
	}
	if r, g, b, _ := decoded.At(10, 10).RGBA(); r>>8 < 250 || g>>8 < 250 || b>>8 < 250 {
		t.Errorf("transparent pixel flattened to %d %d %d, want white", r>>8, g>>8, b>>8)
	}
}

func TestUploadPhoto_RejectsNonImage(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	code, resp := uploadPhoto(t, uid, ex, []byte("definitely not a photo"), "image/jpeg")
	if code != http.StatusUnprocessableEntity || resp["code"] != "PHOTO_INVALID" {
		t.Errorf("%d %v", code, resp)
	}
	code, resp = uploadPhoto(t, uid, ex, nil, "")
	if code != http.StatusUnprocessableEntity || resp["code"] != "PHOTO_INVALID" {
		t.Errorf("missing field: %d %v", code, resp)
	}
	if n := len(photoFiles(t)); n != 0 {
		t.Errorf("%d files left behind", n)
	}
}

func TestUploadPhoto_RejectsOversizedFile(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	big := append(testJPEG(t, 100, 100), make([]byte, 10<<20)...)
	code, resp := uploadPhoto(t, uid, ex, big, "image/jpeg")
	if code != http.StatusRequestEntityTooLarge || resp["code"] != "PHOTO_TOO_LARGE" {
		t.Errorf("%d %v", code, resp)
	}
}

// pngHeader is a valid PNG signature and IHDR claiming w x h with no pixel data: DecodeConfig
// accepts it, so only a pre-decode check stops the allocation.
func pngHeader(w, h uint32) []byte {
	var buf bytes.Buffer
	buf.WriteString("\x89PNG\r\n\x1a\n")
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 2
	chunk := append([]byte("IHDR"), ihdr...)
	binary.Write(&buf, binary.BigEndian, uint32(len(ihdr)))
	buf.Write(chunk)
	binary.Write(&buf, binary.BigEndian, crc32.ChecksumIEEE(chunk))
	return buf.Bytes()
}

func TestUploadPhoto_RejectsTooManyPixels(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	for name, dims := range map[string][2]uint32{"area": {20000, 20000}, "side": {13000, 10}} {
		code, resp := uploadPhoto(t, uid, ex, pngHeader(dims[0], dims[1]), "image/png")
		if code != http.StatusRequestEntityTooLarge || resp["code"] != "PHOTO_TOO_LARGE" {
			t.Errorf("%s: %d %v", name, code, resp)
		}
	}
}

// A full 24 MP phone photo, sent by something that does not resize first, is under the limit;
// the next size up is not. Both are header-only, so an accepted one fails to decode.
func TestUploadPhoto_PixelLimitTakesA24MPPhone(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	if code, resp := uploadPhoto(t, uid, ex, pngHeader(5712, 4284), "image/png"); resp["code"] != "PHOTO_INVALID" {
		t.Errorf("24 MP: %d %v, want it past the size check", code, resp)
	}
	if code, resp := uploadPhoto(t, uid, ex, pngHeader(6000, 4500), "image/png"); resp["code"] != "PHOTO_TOO_LARGE" {
		t.Errorf("27 MP: %d %v", code, resp)
	}
}

// The kinds that take several times the memory to decode get half the limit.
func TestUploadPhoto_HalfTheLimitForDearFiles(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	deep := func(w, h uint32) []byte {
		b := pngHeader(w, h)
		b[24] = 16 // IHDR bit depth; the checksum follows it
		binary.BigEndian.PutUint32(b[29:], crc32.ChecksumIEEE(b[12:29]))
		return b
	}
	progressive := func(w, h int) []byte { return jpegHeader(nil, 0xC2, 1, w, h) }
	for name, big := range map[string][]byte{"16-bit PNG": deep(5000, 3000), "progressive JPEG": progressive(5000, 3000)} {
		if code, resp := uploadPhoto(t, uid, ex, big, ""); resp["code"] != "PHOTO_TOO_LARGE" {
			t.Errorf("%s at 15 MP: %d %v", name, code, resp)
		}
	}
	for name, ok := range map[string][]byte{"16-bit PNG": deep(4000, 3000), "progressive JPEG": progressive(4000, 3000)} {
		if code, resp := uploadPhoto(t, uid, ex, ok, ""); resp["code"] != "PHOTO_INVALID" {
			t.Errorf("%s at 12 MP: %d %v, want it past the size check", name, code, resp)
		}
	}
}

// jpegHeader is a JPEG frame header and scan header, which is all the size check reads.
func jpegHeader(before []byte, frame byte, comps, w, h int) []byte {
	out := append([]byte{0xFF, 0xD8}, before...)
	out = append(out, 0xFF, frame, 0, byte(8+3*comps), 8, byte(h>>8), byte(h), byte(w>>8), byte(w), byte(comps))
	for i := range comps {
		out = append(out, byte(i+1), 0x11, 0)
	}
	return append(out, 0xFF, 0xDA, 0, 8, 1, 1, 0, 0, 63, 0)
}

// The progressive marker's two bytes turn up by chance in EXIF and in the video a motion photo
// carries; only the frame header counts. Stray and fill bytes before it do not hide it.
func TestUploadPhoto_ReadsTheRealFrameHeader(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	exif := []byte{0xFF, 0xE1, 0, 6, 0xFF, 0xC2, 0, 0}
	motion := append(jpegHeader(exif, 0xC0, 3, 5712, 4284), 0xFF, 0xD9, 0xFF, 0xC2, 0, 0)
	if _, resp := uploadPhoto(t, uid, ex, motion, ""); resp["code"] != "PHOTO_INVALID" {
		t.Errorf("baseline 24 MP with the marker in EXIF and after the image: %v, want it past the size check", resp)
	}
	padded := jpegHeader([]byte{0x00, 0x12, 0xFF, 0x00, 0xFF}, 0xC2, 3, 5000, 3000)
	if _, resp := uploadPhoto(t, uid, ex, padded, ""); resp["code"] != "PHOTO_TOO_LARGE" {
		t.Errorf("progressive 15 MP behind stray bytes: %v", resp)
	}
}

func TestUploadPhoto_CMYKCostsMore(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	for _, tc := range []struct {
		name  string
		frame byte
		w, h  int
		want  string
	}{
		{"baseline 12 MP", 0xC0, 4000, 3000, "PHOTO_INVALID"},
		{"baseline 15 MP", 0xC0, 5000, 3000, "PHOTO_TOO_LARGE"},
		{"progressive 6 MP", 0xC2, 3000, 2000, "PHOTO_INVALID"},
		{"progressive 8 MP", 0xC2, 4000, 2000, "PHOTO_TOO_LARGE"},
	} {
		if _, resp := uploadPhoto(t, uid, ex, jpegHeader(nil, tc.frame, 4, tc.w, tc.h), ""); resp["code"] != tc.want {
			t.Errorf("CMYK %s: %v, want %s", tc.name, resp, tc.want)
		}
	}
}

// Only the photo is kept while an upload waits, and nothing of it afterwards.
func TestUploadPhoto_LeavesNoSpoolFile(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	uploadPhoto(t, uid, ex, []byte("not a photo"), "")
	uploadPhoto(t, uid, ex, testJPEG(t, 50, 50), "")
	if files := photoFiles(t); len(files) != 2 {
		t.Errorf("files = %v, want the photo and its thumbnail", files)
	}
}

func TestUploadPhoto_OtherUsersExercise404(t *testing.T) {
	setupTestDB(t)
	a := createTestUser(t)
	b := secondUser(t)
	ex := newCustomID(t, a, "Sled Push")
	if code, resp := uploadPhoto(t, a, ex, testJPEG(t, 50, 50), "image/jpeg"); code != 200 {
		t.Fatalf("%d %v", code, resp)
	}

	code, resp := uploadPhoto(t, b, ex, testJPEG(t, 50, 50), "image/jpeg")
	if code != http.StatusNotFound || resp["code"] != "EXERCISE_NOT_FOUND" {
		t.Errorf("upload: %d %v", code, resp)
	}
	if w := photoRequest(b, ex, http.MethodDelete, "", th.DeleteExercisePhoto); w.Code != http.StatusNotFound {
		t.Errorf("delete: %d", w.Code)
	}
	if w := photoRequest(b, ex, http.MethodGet, "", th.GetExercisePhoto); w.Code != http.StatusNotFound {
		t.Errorf("get: %d", w.Code)
	}
	if w := photoRequest(a, ex, http.MethodGet, "", th.GetExercisePhoto); w.Code != http.StatusOK {
		t.Errorf("owner get: %d", w.Code)
	}

	catalog := createTestExercise(t)
	code, resp = uploadPhoto(t, a, catalog, testJPEG(t, 50, 50), "image/jpeg")
	if code != http.StatusForbidden || resp["code"] != "EXERCISE_NOT_CUSTOM" {
		t.Errorf("catalog upload: %d %v", code, resp)
	}
	if w := photoRequest(a, catalog, http.MethodGet, "", th.GetExercisePhoto); w.Code != http.StatusNotFound {
		t.Errorf("catalog get: %d", w.Code)
	}
}

func TestPhoto_ReplaceDeletesOldFiles(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	_, first := uploadPhoto(t, uid, ex, testJPEG(t, 400, 300), "image/jpeg")
	_, second := uploadPhoto(t, uid, ex, testJPEG(t, 400, 300), "image/jpeg")
	a, b := photoIDOf(first), photoIDOf(second)
	if a == "" || b == "" || a == b {
		t.Fatalf("ids %q %q must differ", a, b)
	}
	if got := photoFiles(t); len(got) != 2 {
		t.Errorf("files = %v, want only the new pair", got)
	}
	for _, thumb := range []bool{false, true} {
		if _, err := os.Stat(th.s.Photos.Path(a, thumb)); !os.IsNotExist(err) {
			t.Errorf("old file (thumb=%v) still there: %v", thumb, err)
		}
	}
}

func TestPhoto_DeleteRemovesFiles(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	uploadPhoto(t, uid, ex, testJPEG(t, 400, 300), "image/jpeg")
	for range 2 { // idempotent
		w := photoRequest(uid, ex, http.MethodDelete, "", th.DeleteExercisePhoto)
		resp := decodeResponse(t, w)
		if w.Code != http.StatusOK || photoIDOf(resp) != "" {
			t.Fatalf("%d %v", w.Code, resp)
		}
	}
	if got := photoFiles(t); len(got) != 0 {
		t.Errorf("files left: %v", got)
	}
	if w := photoRequest(uid, ex, http.MethodGet, "", th.GetExercisePhoto); w.Code != http.StatusNotFound {
		t.Errorf("get after delete: %d", w.Code)
	}
}

func TestDeleteAccount_RemovesPhotoFiles(t *testing.T) {
	setupTestDB(t)
	a := createTestUser(t)
	b := secondUser(t)
	mine := newCustomID(t, a, "Sled Push")
	theirs := newCustomID(t, b, "Sled Push")
	uploadPhoto(t, a, mine, testJPEG(t, 100, 100), "image/jpeg")
	uploadPhoto(t, b, theirs, testJPEG(t, 100, 100), "image/jpeg")
	if n := len(photoFiles(t)); n != 4 {
		t.Fatalf("files = %d", n)
	}
	if err := th.s.User.Delete(a); err != nil {
		t.Fatal(err)
	}
	if n := len(photoFiles(t)); n != 2 {
		t.Errorf("files after delete = %v, want only the other user's pair", photoFiles(t))
	}
	var n int
	db.DB.QueryRow(`SELECT COUNT(*) FROM exercises WHERE photo_id IS NOT NULL`).Scan(&n)
	if n != 1 {
		t.Errorf("photo rows = %d", n)
	}
}

func TestGetPhoto_ServesThumbAndFull(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	_, resp := uploadPhoto(t, uid, ex, testJPEG(t, 800, 600), "image/jpeg")
	id := photoIDOf(resp)

	full := photoRequest(uid, ex, http.MethodGet, "?v="+id, th.GetExercisePhoto)
	thumb := photoRequest(uid, ex, http.MethodGet, "?size=thumb&v="+id, th.GetExercisePhoto)
	for name, w := range map[string]*httptest.ResponseRecorder{"full": full, "thumb": thumb} {
		if w.Code != 200 || w.Header().Get("Content-Type") != "image/jpeg" {
			t.Errorf("%s: %d %q", name, w.Code, w.Header().Get("Content-Type"))
		}
		if cc := w.Header().Get("Cache-Control"); cc != "private, max-age=31536000, immutable" {
			t.Errorf("%s cache = %q", name, cc)
		}
	}
	fc, _ := jpeg.DecodeConfig(bytes.NewReader(full.Body.Bytes()))
	tc, _ := jpeg.DecodeConfig(bytes.NewReader(thumb.Body.Bytes()))
	if fc.Width != 800 || min(tc.Width, tc.Height) != 192 {
		t.Errorf("full %v thumb %v", fc, tc)
	}
	for _, q := range []string{"", "?v=stale"} {
		w := photoRequest(uid, ex, http.MethodGet, q, th.GetExercisePhoto)
		if cc := w.Header().Get("Cache-Control"); cc != "private, no-cache" {
			t.Errorf("%q cache = %q", q, cc)
		}
	}
}

func TestPhotoID_ReachesWorkoutExercises(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	_, resp := uploadPhoto(t, uid, ex, testJPEG(t, 100, 100), "image/jpeg")
	id := photoIDOf(resp)
	res, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, 'w', CURRENT_TIMESTAMP)`, uid)
	if err != nil {
		t.Fatal(err)
	}
	wid, _ := res.LastInsertId()
	if _, err := db.DB.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, 0)`, wid, ex); err != nil {
		t.Fatal(err)
	}
	w, err := th.s.Workout.Get(uid, wid, "")
	if err != nil {
		t.Fatal(err)
	}
	if got := w.Exercises[0].Exercise.PhotoID; got != id {
		t.Errorf("embedded photo_id = %q, want %q", got, id)
	}
}

func TestServerInfo_AdvertisesCustomExercisePhotos(t *testing.T) {
	setupTestDB(t)
	c, w := newContext(0, "GET", "/api/v1/info", nil)
	th.ServerInfo(c)
	if got := decodeResponse(t, w)["data"].(map[string]any)["custom_exercise_photos"]; got != true {
		t.Errorf("custom_exercise_photos = %v, want true", got)
	}
}

// A body that stops after a whole photo, before the closing boundary, is a failed upload.
func TestUploadPhoto_CutShortBodyIsRefused(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, _ := mw.CreateFormFile("photo", "p.jpg")
	part.Write(testJPEG(t, 50, 50))
	mw.WriteField("note", "cut off here")
	c, w := newContext(uid, http.MethodPut, "/api/v1/exercises/1/photo", nil)
	c.Request, _ = http.NewRequest(http.MethodPut, c.Request.URL.String(), &body)
	c.Request.Header.Set("Content-Type", mw.FormDataContentType())
	setParam(c, "id", fmt.Sprint(ex))
	th.UploadExercisePhoto(c)
	if code := decodeResponse(t, w)["code"]; code != "PHOTO_INVALID" {
		t.Errorf("%d %v", w.Code, code)
	}
	if files := photoFiles(t); len(files) != 0 {
		t.Errorf("files left: %v", files)
	}
}
