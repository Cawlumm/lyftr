package stores

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"testing"
	"time"
)

// readFlag records whether the upload was read, which must not happen while it waits.
type readFlag struct {
	*bytes.Reader
	read bool
}

func (r *readFlag) Read(p []byte) (int, error) {
	r.read = true
	return r.Reader.Read(p)
}

func holdDecoder(t *testing.T, wait time.Duration) (release func()) {
	t.Helper()
	old := photoWait
	photoWait = wait
	for range maxPhotoWork {
		photoWork <- struct{}{}
	}
	held := true
	release = func() {
		if held {
			for range maxPhotoWork {
				<-photoWork
			}
			held = false
		}
	}
	t.Cleanup(func() { release(); photoWait = old })
	return release
}

func smallUpload(t *testing.T) *readFlag {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 40, 30)), nil); err != nil {
		t.Fatal(err)
	}
	return &readFlag{Reader: bytes.NewReader(buf.Bytes())}
}

func TestProcessPhoto_GivesUpAfterTheWait(t *testing.T) {
	holdDecoder(t, 20*time.Millisecond)
	upload := smallUpload(t)
	if _, _, err := processPhoto(context.Background(), upload, exercisePhotoRules); !errors.Is(err, ErrPhotoBusy) {
		t.Fatalf("err = %v, want ErrPhotoBusy", err)
	}
	if upload.read {
		t.Error("the upload was read while waiting")
	}
}

func TestProcessPhoto_WaitsForItsTurn(t *testing.T) {
	release := holdDecoder(t, 10*time.Second)
	done := make(chan error, 1)
	upload := smallUpload(t)
	go func() {
		_, _, err := processPhoto(context.Background(), upload, exercisePhotoRules)
		done <- err
	}()
	select {
	case err := <-done:
		t.Fatalf("decoded while the decoder was held: %v", err)
	case <-time.After(50 * time.Millisecond):
	}
	release()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

// A cancelled request leaves the queue instead of holding its place.
func TestProcessPhoto_LeavesWithItsRequest(t *testing.T) {
	holdDecoder(t, 10*time.Second)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, err := processPhoto(ctx, smallUpload(t), exercisePhotoRules); !errors.Is(err, ErrPhotoBusy) {
		t.Fatalf("err = %v", err)
	}
}
