package stores

import (
	"image"
	"image/color"
	"testing"
)

func TestHalve(t *testing.T) {
	// Quadrants in four colours: halving must keep each where it was.
	src := image.NewRGBA(image.Rect(0, 0, 4032, 3024))
	cols := []color.RGBA{{255, 0, 0, 255}, {0, 255, 0, 255}, {0, 0, 255, 255}, {200, 200, 0, 255}}
	quad := func(x, y, w, h int) int { return x*2/w + 2*(y*2/h) }
	for y := range 3024 {
		for x := range 4032 {
			src.SetRGBA(x, y, cols[quad(x, y, 4032, 3024)])
		}
	}
	got := halve(src, 1600, 1200)
	if b := got.Bounds(); b.Dx() != 2016 || b.Dy() != 1512 {
		t.Fatalf("size %v, want 2016x1512", b)
	}
	for _, p := range []image.Point{{10, 10}, {2000, 10}, {10, 1500}, {2000, 1500}} {
		want := cols[quad(p.X, p.Y, 2016, 1512)]
		if c := color.RGBAModel.Convert(got.At(p.X, p.Y)); c != want {
			t.Errorf("at %v: %v, want %v", p, c, want)
		}
	}
	// Under the threshold, or with no room to halve, the source is used as it is.
	small := image.NewRGBA(image.Rect(0, 0, 750, 500))
	if halve(small, 288, 192) != image.Image(small) {
		t.Error("a small source was halved")
	}
	if halve(src, 2100, 1600) != image.Image(src) {
		t.Error("halved below the target")
	}
}
