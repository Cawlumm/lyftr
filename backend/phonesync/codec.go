package phonesync

import (
	"bytes"
	"compress/flate"
	_ "embed"
	"encoding/json"
	"io"
	"sync"
)

// One visit's changes are too short to squeeze well alone, so they are squeezed against a word list
// made from an invented person's documents. The list is part of the stored format: never edit
// words.txt. A better list is a second file with the next number, and this one stays readable.
//
//go:embed words.txt
var words []byte

const wordsNo = 1

// A flate writer takes about 800 KB to set up, so they are used again.
var (
	deflaters = sync.Pool{New: func() any { w, _ := flate.NewWriterDict(io.Discard, 5, words); return w }}
	inflaters = sync.Pool{New: func() any { return flate.NewReaderDict(bytes.NewReader(nil), words) }}
)

func squeeze(docs []json.RawMessage) Parcel {
	text := list(docs)
	out := bytes.NewBuffer([]byte{wordsNo})
	w := deflaters.Get().(*flate.Writer)
	w.Reset(out)
	_, _ = w.Write(text) // a bytes.Buffer does not fail
	_ = w.Close()
	deflaters.Put(w)
	return Parcel{Docs: len(docs), Size: len(text), Body: out.Bytes()}
}

// expand writes the parcel's text to dst. It never writes more than the parcel says it holds.
func expand(dst *bytes.Buffer, p Parcel) error {
	if len(p.Body) == 0 || p.Body[0] != wordsNo {
		return ErrUnreadable
	}
	r := inflaters.Get().(io.ReadCloser)
	defer inflaters.Put(r)
	if err := r.(flate.Resetter).Reset(bytes.NewReader(p.Body[1:]), words); err != nil {
		return ErrUnreadable
	}
	n, err := io.Copy(dst, io.LimitReader(r, int64(p.Size)+1))
	if err != nil || n != int64(p.Size) {
		return ErrUnreadable
	}
	return nil
}

// list joins documents as they were sent: encoding them again would rewrite characters, and phones
// compare the text of two documents.
func list(docs []json.RawMessage) []byte {
	return append(append([]byte{'['}, bytes.Join(asBytes(docs), []byte{','})...), ']')
}

func asBytes(docs []json.RawMessage) [][]byte {
	out := make([][]byte, len(docs))
	for i, d := range docs {
		out[i] = d
	}
	return out
}
