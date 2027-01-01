// Package shop is what the server has to do with the company that takes the payments, RevenueCat: when
// an account is deleted, its customer there is deleted too. Nothing else is asked of it, and nothing
// goes there but the account's shop_id.
package shop

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
)

// Customers is the payment company as the server sees it.
type Customers interface {
	// Forget deletes the customer of a shop_id. One that is not there is not an error.
	Forget(ctx context.Context, shopID string) error
}

// API is where RevenueCat's REST API v2 lives.
const API = "https://api.revenuecat.com/v2"

// New is RevenueCat with a project and a secret key that may write customers
// (customer_information:customers:read_write). Without a key it is Nobody.
func New(project, key string) Customers {
	if key == "" {
		return Nobody{}
	}
	return NewAt(API, project, key)
}

// NewAt is New at another address, which a test stands in at.
func NewAt(api, project, key string) Customers {
	return revenueCat{api: api, project: project, key: key, http: &http.Client{
		Timeout: 10 * time.Second,
		// The key is for this address alone.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// Nobody is what a server without a key has: it asks nobody, and what is owed stays noted.
type Nobody struct{}

func (Nobody) Forget(context.Context, string) error { return accounts.ErrLater }

type revenueCat struct {
	api, project, key string
	http              *http.Client
}

// Forget is "Delete a customer", DELETE /v2/projects/{project_id}/customers/{customer_id}:
// https://www.revenuecat.com/docs/api-v2/customer
// 200 means that the deletion is queued there (accounts.ForgetAll asks again for a month), 404 that there
// is no such customer, or no such project: a wrong project id must not count as done, so a 404 is believed
// only if the project answers to "List customers".
func (r revenueCat) Forget(ctx context.Context, shopID string) error {
	customers := r.api + "/projects/" + url.PathEscape(r.project) + "/customers"
	status, err := r.ask(ctx, http.MethodDelete, customers+"/"+url.PathEscape(shopID))
	if err != nil || status == http.StatusOK {
		return err
	}
	if status != http.StatusNotFound {
		return fmt.Errorf("revenuecat: deleting a customer: status %d", status)
	}
	project, err := r.ask(ctx, http.MethodGet, customers+"?limit=1")
	if err == nil && project != http.StatusOK {
		err = fmt.Errorf("revenuecat: deleting a customer: status 404, and the project does not answer: status %d", project)
	}
	return err
}

// ask is one request with the key, answered by its status.
func (r revenueCat) ask(ctx context.Context, method, at string) (int, error) {
	req, err := http.NewRequestWithContext(ctx, method, at, nil)
	if err != nil {
		return 0, fmt.Errorf("revenuecat: cannot ask: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+r.key)
	res, err := r.http.Do(req)
	if err != nil {
		// Not the error as it is: it has the address, and with it the shop_id, which is not for a log.
		if u, ok := err.(*url.Error); ok {
			err = u.Err
		}
		return 0, fmt.Errorf("revenuecat: no answer: %w", err)
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
	return res.StatusCode, nil
}
