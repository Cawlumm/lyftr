package controllers

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// A server for phones only runs with little memory, so only maxUploads photos are held at once, one for
// an account, and one of them is decoded at a time (stores.PhonePhoto). uploadTime ends a slow sender's
// hold on a place. It is less than the minute the phone waits and the server may write in (main.go), so
// that the answer still arrives.
const (
	maxUploads = 4
	uploadTime = 45 * time.Second
)

// photoCaller is the account asking about its photos, or false when the request has been answered.
func (h *Handler) photoCaller(c *gin.Context) (uid int64, ok bool) {
	if ok, wait := h.photoByUser.Allow(middleware.UserKey(c)); !ok {
		middleware.Reject(c, wait)
		return 0, false
	}
	// Everybody shares the demo account, so one visitor's photo would reach the next one.
	if isDemoAccount(c.GetString(middleware.UserEmailKey)) {
		utils.Fail(c, utils.CodeDemoAccountProtected, nil)
		return 0, false
	}
	return middleware.UserID(c), true
}

// PutPhonePhoto answers PUT /phone-photos/:id: multipart field "photo", kept under the id the phone made.
// A photo never changes under its id, so one that is there already is answered as stored and costs nothing.
func (h *Handler) PutPhonePhoto(c *gin.Context) {
	uid, ok := h.photoCaller(c)
	if !ok {
		return
	}
	id := c.Param("id")
	if !phonephotos.ValidID(id) {
		utils.Fail(c, utils.CodePhotoInvalid, nil)
		return
	}
	done, ok := h.uploading.begin(uid)
	if !ok {
		utils.Fail(c, utils.CodePhotoBusy, nil)
		return
	}
	defer done()
	_ = http.NewResponseController(c.Writer).SetReadDeadline(time.Now().Add(uploadTime))
	raw, err := readUpload(c.Request)
	if err != nil {
		var tooLarge *http.MaxBytesError
		var network net.Error
		switch {
		case errors.As(err, &tooLarge):
			utils.Fail(c, utils.CodePhotoTooLarge, nil)
		case errors.As(err, &network), errors.Is(err, io.ErrUnexpectedEOF):
			// It did not all arrive, which says nothing about the photo: the phone sends it again. A phone
			// gives up for good on one that is called invalid.
			utils.Fail(c, utils.CodePhotoBusy, nil)
		default:
			utils.Fail(c, utils.CodePhotoInvalid, nil)
		}
		return
	}

	ctx := c.Request.Context()
	there, err := h.photos.Has(ctx, uid, id)
	if utils.DBError(c, err) {
		return
	}
	if there {
		utils.OK(c, gin.H{"id": id})
		return
	}
	var counted []accounts.Use
	if n := config.C.PhotoUploadDailyLimit; n > 0 {
		counted = []accounts.Use{use(dayLimit("photo-upload", n), strconv.FormatInt(uid, 10))}
		if !h.take(c, counted...) {
			return
		}
	}
	added, err := h.keepPhoto(ctx, uid, id, raw)
	if !added {
		h.giveBack(ctx, counted...)
	}
	switch {
	case err == nil:
		utils.OK(c, gin.H{"id": id})
	case errors.Is(err, phonephotos.ErrNobody):
		utils.Fail(c, utils.CodeSessionInvalid, nil)
	case errors.Is(err, phonephotos.ErrFull):
		utils.Fail(c, utils.CodePhotoLimit, map[string]any{"max": phonephotos.MaxPhotos})
	case photoFailure(c, err):
	}
}

// keepPhoto makes the two renditions of an upload and stores them.
func (h *Handler) keepPhoto(ctx context.Context, uid int64, id string, raw []byte) (added bool, err error) {
	full, thumb, err := stores.PhonePhoto(ctx, bytes.NewReader(raw))
	if err != nil {
		return false, err
	}
	return h.photos.Put(ctx, uid, phonephotos.Photo{ID: id, Full: full, Thumb: thumb})
}

// readUpload reads the multipart field "photo" into memory: a server on Google has no disk to put it on,
// and what it has for one is memory too. The route's body cap bounds it.
func readUpload(r *http.Request) ([]byte, error) {
	parts, err := r.MultipartReader()
	if err != nil {
		return nil, err
	}
	var photo bytes.Buffer
	for {
		part, err := parts.NextPart()
		// Not errors.Is: a body cut short comes back as a wrapped EOF and is a failure.
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		if photo.Len() == 0 && part.FormName() == "photo" {
			// Once, at the size it says: growing by doubling would take several times that.
			if n := r.ContentLength; n > 0 && n <= stores.MaxPhoneUpload {
				photo.Grow(int(n) + bytes.MinRead)
			}
			if _, err := photo.ReadFrom(part); err != nil {
				return nil, err
			}
		}
	}
	if photo.Len() == 0 {
		return nil, http.ErrMissingFile
	}
	return photo.Bytes(), nil
}

// ListPhonePhotos answers GET /phone-photos with the ids the account has.
func (h *Handler) ListPhonePhotos(c *gin.Context) {
	uid, ok := h.photoCaller(c)
	if !ok {
		return
	}
	ids, err := h.photos.IDs(c.Request.Context(), uid)
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, gin.H{"ids": append([]string{}, ids...)})
}

// GetPhonePhoto answers GET /phone-photos/:id with the JPEG, ?size=thumb the small one.
func (h *Handler) GetPhonePhoto(c *gin.Context) {
	uid, ok := h.photoCaller(c)
	if !ok {
		return
	}
	data, err := h.photos.Get(c.Request.Context(), uid, c.Param("id"), c.Query("size") == "thumb")
	switch {
	case errors.Is(err, phonephotos.ErrNone):
		utils.Fail(c, utils.CodePhotoNotFound, nil)
	case utils.DBError(c, err):
	default:
		// The phone keeps a file of its own, and a copy in its system's cache would outlive signing out.
		c.Header("Cache-Control", "no-store")
		c.Data(http.StatusOK, "image/jpeg", data)
	}
}

// DeletePhonePhoto answers DELETE /phone-photos/:id, the same whether or not it was there.
func (h *Handler) DeletePhonePhoto(c *gin.Context) {
	uid, ok := h.photoCaller(c)
	if !ok {
		return
	}
	if utils.DBError(c, h.photos.Delete(c.Request.Context(), uid, c.Param("id"))) {
		return
	}
	utils.OK(c, gin.H{"deleted": true})
}
