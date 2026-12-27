package controllers

import (
	"errors"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// photoFailure maps a photo store error to its response, reporting whether it wrote one.
func photoFailure(c *gin.Context, err error) bool {
	switch {
	case errors.Is(err, stores.ErrPhotoInvalid):
		utils.Fail(c, utils.CodePhotoInvalid, nil)
		return true
	case errors.Is(err, stores.ErrPhotoTooLarge):
		utils.Fail(c, utils.CodePhotoTooLarge, nil)
		return true
	case errors.Is(err, stores.ErrPhotoBusy):
		utils.Fail(c, utils.CodePhotoBusy, nil)
		return true
	}
	return customExerciseFailure(c, err, "")
}

// UploadExercisePhoto takes one photo for the caller's own custom exercise, multipart field
// "photo". The part's Content-Type is ignored: the store decides by decoding.
func (h *Handler) UploadExercisePhoto(c *gin.Context) {
	id, ok := exerciseIDParam(c)
	if !ok {
		return
	}
	uid := middleware.UserID(c)
	// Ownership first, so a catalog row answers 403 and another user's 404 whatever was sent.
	if err := h.s.Exercise.CheckOwned(uid, id); customExerciseFailure(c, err, "") {
		return
	}
	upload, discard, err := h.receivePhoto(c.Request)
	if err != nil {
		var tooLarge *http.MaxBytesError
		var disk *fs.PathError
		switch {
		case errors.As(err, &tooLarge):
			utils.Fail(c, utils.CodePhotoTooLarge, nil)
		case errors.As(err, &disk):
			log.Printf("exercise photo: receive: %v", err)
			utils.InternalError(c)
		default:
			utils.Fail(c, utils.CodePhotoInvalid, nil)
		}
		return
	}
	defer discard()
	e, err := h.s.Exercise.SetPhoto(c.Request.Context(), uid, id, upload)
	if photoFailure(c, err) {
		return
	}
	utils.OK(c, e)
}

// receivePhoto streams the multipart field "photo" to disk and reads nothing else into memory:
// an upload may have to wait for its turn to decode. The route's body cap (middleware) ends an
// oversized body with a MaxBytesError; the store bounds the photo again, so the limit holds
// wherever the handler is mounted.
func (h *Handler) receivePhoto(r *http.Request) (upload io.Reader, discard func(), err error) {
	parts, err := r.MultipartReader()
	if err != nil {
		return nil, nil, err
	}
	var file *os.File
	var remove func()
	// Not the named result: a failing return sets that to nil before this runs.
	defer func() {
		if err != nil && remove != nil {
			remove()
		}
	}()
	for {
		part, nextErr := parts.NextPart()
		// Not errors.Is: a body cut short comes back as a wrapped EOF and is a failure.
		if nextErr == io.EOF {
			break
		}
		if nextErr != nil {
			return nil, nil, nextErr
		}
		if file == nil && part.FormName() == "photo" && part.FileName() != "" {
			var spoolErr error
			if file, remove, spoolErr = h.s.Photos.Spool(part); spoolErr != nil {
				return nil, nil, spoolErr
			}
		}
	}
	if file == nil {
		return nil, nil, http.ErrMissingFile
	}
	return file, remove, nil
}

// DeleteExercisePhoto removes the photo; it is idempotent.
func (h *Handler) DeleteExercisePhoto(c *gin.Context) {
	id, ok := exerciseIDParam(c)
	if !ok {
		return
	}
	e, err := h.s.Exercise.ClearPhoto(middleware.UserID(c), id)
	if customExerciseFailure(c, err, "") {
		return
	}
	utils.OK(c, e)
}

// GetExercisePhoto serves the caller's own photo as JPEG: ?size=thumb for the list tile,
// full otherwise. The URL is immutable only when ?v names the current photo_id, so a client
// holding a stale id revalidates instead of being pinned to the old picture.
func (h *Handler) GetExercisePhoto(c *gin.Context) {
	id, ok := exerciseIDParam(c)
	if !ok {
		return
	}
	path, photoID, err := h.s.Exercise.PhotoFile(middleware.UserID(c), id, c.Query("size") == "thumb")
	switch {
	case errors.Is(err, stores.ErrExerciseNotFound), errors.Is(err, stores.ErrNoPhoto):
		utils.Fail(c, utils.CodeExerciseNotFound, nil)
		return
	case utils.DBError(c, err):
		return
	}
	if c.Query("v") == photoID {
		c.Header("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		c.Header("Cache-Control", "private, no-cache")
	}
	c.Header("Content-Type", "image/jpeg")
	c.File(path)
}
