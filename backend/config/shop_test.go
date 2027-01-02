package config

import (
	"bytes"
	"encoding/json"
	"log"
	"os"
	"strings"
	"testing"
	"time"
)

func TestReadShop(t *testing.T) {
	day := time.Date(2030, 1, 31, 0, 0, 0, 0, time.UTC)
	for name, c := range map[string]struct {
		phones bool
		env    map[string]string
		shop   bool
		from   time.Time
		bad    bool
	}{
		"nothing set":            {phones: true},
		"nothing set, own":       {},
		"shop":                   {phones: true, env: map[string]string{"SHOP": "true"}, shop: true},
		"shop and a date":        {phones: true, env: map[string]string{"SHOP": "true", "ROUTINE_LIMIT_FROM": "2030-01-31"}, shop: true, from: day},
		"a moment":               {phones: true, env: map[string]string{"SHOP": "true", "ROUTINE_LIMIT_FROM": "2030-01-31T00:00:00Z"}, shop: true, from: day},
		"shop on own server":     {env: map[string]string{"SHOP": "true"}, bad: true},
		"a date without a shop":  {phones: true, env: map[string]string{"ROUTINE_LIMIT_FROM": "2030-01-31"}, bad: true},
		"not a date":             {phones: true, env: map[string]string{"SHOP": "true", "ROUTINE_LIMIT_FROM": "31.01.2030"}, bad: true},
		"a key without project":  {phones: true, env: map[string]string{"REVENUECAT_SECRET_KEY": "made-up"}, bad: true},
		"a project without key":  {phones: true, env: map[string]string{"REVENUECAT_PROJECT_ID": "made-up"}, bad: true},
		"keys without the shop":  {env: map[string]string{"REVENUECAT_PROJECT_ID": "p", "REVENUECAT_SECRET_KEY": "k"}},
		"a shop that is not set": {phones: true, env: map[string]string{"SHOP": "maybe"}, bad: true},
	} {
		got := &Config{PhonesOnly: c.phones}
		err := readShop(got, func(k string) string { return c.env[k] })
		if (err != nil) != c.bad {
			t.Errorf("%s: %v", name, err)
		} else if !c.bad && (got.Shop != c.shop || !got.RoutineLimitFrom.Equal(c.from)) {
			t.Errorf("%s: %v %v", name, got.Shop, got.RoutineLimitFrom)
		}
	}
}

func TestAShopWithoutItsKeyIsSaidAtStart(t *testing.T) {
	var said bytes.Buffer
	log.SetOutput(&said)
	defer log.SetOutput(os.Stderr)
	for _, c := range []struct {
		env  map[string]string
		warn bool
	}{
		{map[string]string{"SHOP": "true"}, true},
		{map[string]string{"SHOP": "true", "REVENUECAT_PROJECT_ID": "proj1", "REVENUECAT_SECRET_KEY": "sk_made_up"}, false},
		{map[string]string{}, false},
	} {
		said.Reset()
		if err := readShop(&Config{PhonesOnly: true}, func(k string) string { return c.env[k] }); err != nil {
			t.Fatal(err)
		}
		if got := strings.Contains(said.String(), "without REVENUECAT_SECRET_KEY"); got != c.warn {
			t.Errorf("%v: said %q", c.env, said.String())
		}
	}
}

// The numbers the apps are told, and each setting that changes one.
func TestReadFree(t *testing.T) {
	const usual = `{"programs":3,"exercises":7,"scans_a_day":3,"chart_months":3,"suggestions":3,"changed_weeks":2,"muscle_map":"week"}`
	for name, c := range map[string]struct {
		noShop bool
		env    map[string]string
		want   string // empty: refused
	}{
		"no shop":                   {noShop: true, want: `{}`},
		"no shop but a limit":       {noShop: true, env: map[string]string{"FREE_SCANS_A_DAY": "3"}},
		"no shop but no limit":      {noShop: true, env: map[string]string{"FREE_MUSCLE_MAP": "none"}},
		"nothing said":              {want: usual},
		"others":                    {env: map[string]string{"FREE_PROGRAMS": "4", "FREE_EXERCISES": "8", "FREE_SCANS_A_DAY": "5", "FREE_CHART_MONTHS": "6", "FREE_SUGGESTIONS": "9", "FREE_CHANGED_WEEKS": "1", "FREE_MUSCLE_MAP": "month"}, want: `{"programs":4,"exercises":8,"scans_a_day":5,"chart_months":6,"suggestions":9,"changed_weeks":1,"muscle_map":"month"}`},
		"none is no limit":          {env: map[string]string{"FREE_SCANS_A_DAY": "none", "FREE_MUSCLE_MAP": "none"}, want: `{"programs":3,"exercises":7,"chart_months":3,"suggestions":3,"changed_weeks":2}`},
		"nothing free is a mistake": {env: map[string]string{"FREE_PROGRAMS": "0"}},
		"below nothing":             {env: map[string]string{"FREE_PROGRAMS": "-1"}},
		"not a number":              {env: map[string]string{"FREE_EXERCISES": "seven"}},
		"not a stretch":             {env: map[string]string{"FREE_MUSCLE_MAP": "day"}},
	} {
		env := map[string]string{}
		if !c.noShop {
			env["SHOP"] = "true"
		}
		for k, v := range c.env {
			env[k] = v
		}
		got := &Config{PhonesOnly: true}
		if err := readShop(got, func(k string) string { return env[k] }); (err != nil) != (c.want == "") {
			t.Errorf("%s: %v", name, err)
		} else if said, _ := json.Marshal(got.Free); c.want != "" && string(said) != c.want {
			t.Errorf("%s: %s, want %s", name, said, c.want)
		}
	}
}
