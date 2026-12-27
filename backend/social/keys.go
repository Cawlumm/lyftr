package social

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// keysLeast and keysMost bound how long keys are kept, whatever the provider says: Apple says not at
	// all, and a key it brings out meanwhile is fetched because it is unknown.
	keysLeast = time.Hour
	keysMost  = 24 * time.Hour
	// keysStale is how much longer they serve while the provider cannot be reached.
	keysStale = 24 * time.Hour
	// From the start of one fetch to the next, so that tokens with made-up key names do not cause one each.
	// After a failure it must be longer than the client waits, or every sign-in would wait for a provider
	// that does not answer.
	afterFetch, afterFailure = time.Minute, 2 * answerTime
)

// keys are the public keys of one provider.
type keys struct {
	url string

	fetching sync.Mutex // held during a fetch, so that there is one at a time
	next     time.Time  // when another may start; under fetching
	failed   bool       // the last fetch; under fetching

	mu    sync.Mutex
	held  map[string]*rsa.PublicKey
	fresh time.Time
}

func (k *keys) get(id string, now time.Time) *rsa.PublicKey {
	k.mu.Lock()
	defer k.mu.Unlock()
	if now.Before(k.fresh) {
		return k.held[id]
	}
	return nil
}

func (k *keys) find(ctx context.Context, c *http.Client, id string, now time.Time) (*rsa.PublicKey, error) {
	if key := k.get(id, now); key != nil {
		return key, nil
	}
	k.fetching.Lock()
	defer k.fetching.Unlock()
	if key := k.get(id, now); key != nil {
		return key, nil
	}
	if !now.Before(k.next) {
		// Others wait for these keys too, so this caller hanging up must not stop it.
		held, life, err := fetch(context.WithoutCancel(ctx), c, k.url)
		if k.failed = err != nil; k.failed {
			log.Printf("social sign-in: keys: %v", err)
			k.next = now.Add(afterFailure)
		} else {
			k.next = now.Add(afterFetch)
			k.mu.Lock()
			k.held, k.fresh = held, now.Add(life)
			k.mu.Unlock()
		}
	}
	if !k.failed {
		if key := k.get(id, now); key != nil {
			return key, nil
		}
		return nil, ErrInvalid
	}
	if key := k.get(id, now.Add(-keysStale)); key != nil {
		return key, nil
	}
	return nil, ErrUnreachable
}

func fetch(ctx context.Context, c *http.Client, url string) (map[string]*rsa.PublicKey, time.Duration, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, 0, err
	}
	body, status, header, err := do(c, req)
	if err != nil {
		return nil, 0, err
	}
	if status != http.StatusOK {
		return nil, 0, fmt.Errorf("%s answered %d", url, status)
	}
	var set struct {
		Keys []struct{ Kid, Kty, N, E string }
	}
	if err := json.Unmarshal(body, &set); err != nil {
		return nil, 0, fmt.Errorf("%s did not answer in JSON", url)
	}
	held := map[string]*rsa.PublicKey{}
	for _, j := range set.Keys {
		n, err := base64.RawURLEncoding.DecodeString(j.N)
		e, err2 := base64.RawURLEncoding.DecodeString(j.E)
		if j.Kty != "RSA" || j.Kid == "" || errors.Join(err, err2) != nil || len(n) < 256 || len(e) == 0 || len(e) > 4 {
			continue
		}
		held[j.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(e).Int64())}
	}
	if len(held) == 0 {
		return nil, 0, fmt.Errorf("%s has no key that can be used", url)
	}
	return held, life(header.Get("Cache-Control")), nil
}

func life(cacheControl string) time.Duration {
	for part := range strings.SplitSeq(cacheControl, ",") {
		if s, ok := strings.CutPrefix(strings.TrimSpace(part), "max-age="); ok {
			if n, err := strconv.Atoi(s); err == nil {
				return min(max(time.Duration(n)*time.Second, keysLeast), keysMost)
			}
		}
	}
	return keysLeast
}

func do(c *http.Client, req *http.Request) ([]byte, int, http.Header, error) {
	res, err := c.Do(req)
	if err != nil {
		return nil, 0, nil, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	return body, res.StatusCode, res.Header, err
}
