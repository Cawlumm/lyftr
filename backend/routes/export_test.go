package routes

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestExportRequiresAuth(t *testing.T) {
	a := newAPI(t)
	for _, format := range []string{"json", "csv"} {
		code, body := a.do("GET", "/api/v1/export?format="+format, "", nil)
		wantError(t, "export "+format, code, body, 401, "SIGN_IN_REQUIRED", "You need to sign in to do that.")
	}
}

func TestExportDownloadsAreAttachments(t *testing.T) {
	a := newAPI(t)
	access, _ := a.register("export@example.com")

	get := func(query string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/api/v1/export"+query, nil)
		req.Header.Set("Authorization", "Bearer "+access)
		w := httptest.NewRecorder()
		a.r.ServeHTTP(w, req)
		return w
	}

	for query, want := range map[string]struct{ typ, ext, start string }{
		"":             {"application/json", "json", `{"schema_version":1`},
		"?format=json": {"application/json", "json", `{"schema_version":1`},
		"?format=csv":  {"text/csv", "csv", "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (lb),"},
	} {
		w := get(query)
		if w.Code != http.StatusOK {
			t.Fatalf("%q = %d %s", query, w.Code, w.Body.String())
		}
		if !strings.HasPrefix(w.Header().Get("Content-Type"), want.typ) {
			t.Errorf("%q content type = %q", query, w.Header().Get("Content-Type"))
		}
		cd := w.Header().Get("Content-Disposition")
		if !strings.HasPrefix(cd, `attachment; filename="lyftr-export-`) || !strings.HasSuffix(cd, `.`+want.ext+`"`) {
			t.Errorf("%q content disposition = %q", query, cd)
		}
		if !strings.HasPrefix(w.Body.String(), want.start) {
			t.Errorf("%q body starts %q", query, w.Body.String()[:min(60, w.Body.Len())])
		}
	}

	code, body := a.do("GET", "/api/v1/export?format=xml", access, nil)
	wantError(t, "bad format", code, body, 400, "INVALID_EXPORT_FORMAT", "Format must be json or csv.")
}
