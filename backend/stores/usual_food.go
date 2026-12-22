package stores

import (
	"database/sql"
	"slices"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

// What a person usually eats, for adding it in one tap.
//
// "At this hour" is by each entry's own recorded local time: within usualHours of the hour
// asked for, around midnight too, over the last usualDays. Foods are ranked by the number of
// days they were eaten then, the latest first among equals, and carry the amount of the last
// time they were eaten at any hour. A food is one name and brand.

const (
	usualDays  = 42
	usualHours = 2
	usualMax   = 8
	ownMax     = 50
)

const foodColumns = `name, brand, meal, calories, protein, carbs, fat, fiber, servings, serving_size, serving_quantity, serving_unit, barcode, image_url`

// FoodAmount is a food with the amount it was last had: the fields a new entry is logged with.
type FoodAmount struct {
	Name            string  `json:"name"`
	Brand           string  `json:"brand,omitempty"`
	Meal            string  `json:"meal,omitempty"`
	Calories        float64 `json:"calories"`
	Protein         float64 `json:"protein"`
	Carbs           float64 `json:"carbs"`
	Fat             float64 `json:"fat"`
	Fiber           float64 `json:"fiber"`
	Servings        float64 `json:"servings"`
	ServingSize     string  `json:"serving_size,omitempty"`
	ServingQuantity float64 `json:"serving_quantity,omitempty"`
	ServingUnit     string  `json:"serving_unit,omitempty"`
	Barcode         string  `json:"barcode,omitempty"`
	ImageURL        string  `json:"image_url,omitempty"`
}

func (f *FoodAmount) fields() []any {
	return []any{&f.Name, &f.Brand, &f.Meal, &f.Calories, &f.Protein, &f.Carbs, &f.Fat, &f.Fiber,
		&f.Servings, &f.ServingSize, &f.ServingQuantity, &f.ServingUnit, &f.Barcode, &f.ImageURL}
}

type OwnFood struct {
	ID int64 `json:"id"`
	FoodAmount
}

type UsualFood struct {
	// UserID says whose answer this is, for the copy the phone keeps.
	UserID    int64        `json:"user_id"`
	Date      string       `json:"date"`
	Hour      int          `json:"hour"`
	Usual     []FoodAmount `json:"usual"`
	Yesterday []FoodAmount `json:"yesterday"`
	Own       []OwnFood    `json:"own"`
}

// keepOwnFood keeps a food written by hand, and brings a kept one up to the amount just logged.
func keepOwnFood(tx *sql.Tx, uid int64, req models.LogFoodRequest) error {
	values := []any{req.Calories, req.Protein, req.Carbs, req.Fat, req.Fiber, req.Servings,
		req.ServingSize, req.ServingQuantity, req.ServingUnit, time.Now().UTC()}
	if req.Own {
		_, err := tx.Exec(`INSERT INTO own_foods (user_id, name, brand, calories, protein, carbs, fat, fiber, servings, serving_size, serving_quantity, serving_unit, used_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (user_id, name, brand) DO UPDATE SET calories = excluded.calories, protein = excluded.protein, carbs = excluded.carbs,
				fat = excluded.fat, fiber = excluded.fiber, servings = excluded.servings, serving_size = excluded.serving_size,
				serving_quantity = excluded.serving_quantity, serving_unit = excluded.serving_unit, used_at = excluded.used_at`,
			append([]any{uid, req.Name, req.Brand}, values...)...)
		return err
	}
	_, err := tx.Exec(`UPDATE own_foods SET calories = ?, protein = ?, carbs = ?, fat = ?, fiber = ?, servings = ?, serving_size = ?,
		serving_quantity = ?, serving_unit = ?, used_at = ? WHERE user_id = ? AND name = ? AND brand = ?`,
		append(values, uid, req.Name, req.Brand)...)
	return err
}

func (s *FoodStore) Usual(uid int64, date string, hour int) (UsualFood, error) {
	out := UsualFood{UserID: uid, Date: date, Hour: hour, Usual: []FoodAmount{}, Yesterday: []FoodAmount{}, Own: []OwnFood{}}
	day, err := time.Parse("2006-01-02", date)
	if err != nil {
		return out, err
	}
	since := day.AddDate(0, 0, -(usualDays - 1)).Format("2006-01-02")
	yesterday := day.AddDate(0, 0, -1).Format("2006-01-02")

	rows, err := s.db.Query(`SELECT logged_on, logged_at, COALESCE(tz_offset_minutes, 0), `+foodColumns+`
		FROM food_logs WHERE user_id = ? AND logged_on >= ? AND logged_on <= ? ORDER BY logged_at, id`, uid, since, date)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	type food struct {
		last FoodAmount
		days map[string]bool // days it was eaten around this hour
		at   time.Time       // the latest of those
	}
	foods := map[[2]string]*food{}
	for rows.Next() {
		var on string
		var at storedTime
		var off int
		var amount FoodAmount
		if err := rows.Scan(append([]any{&on, &at, &off}, amount.fields()...)...); err != nil {
			return out, err
		}
		if on == yesterday {
			out.Yesterday = append(out.Yesterday, amount)
		}
		key := [2]string{strings.ToLower(amount.Name), strings.ToLower(amount.Brand)}
		f := foods[key]
		if f == nil {
			f = &food{days: map[string]bool{}}
			foods[key] = f
		}
		f.last = amount // rows come oldest first
		apart := (at.t.Add(time.Duration(off)*time.Minute).Hour() - hour + 24) % 24
		if min(apart, 24-apart) <= usualHours {
			f.days[on] = true
			f.at = at.t
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows.Close()

	var ranked []*food
	for _, f := range foods {
		if len(f.days) > 0 {
			ranked = append(ranked, f)
		}
	}
	slices.SortFunc(ranked, func(a, b *food) int {
		if n := len(b.days) - len(a.days); n != 0 {
			return n
		}
		if n := b.at.Compare(a.at); n != 0 {
			return n
		}
		return strings.Compare(a.last.Name, b.last.Name)
	})
	for _, f := range ranked[:min(len(ranked), usualMax)] {
		out.Usual = append(out.Usual, f.last)
	}

	rows, err = s.db.Query(`SELECT id, name, brand, '', calories, protein, carbs, fat, fiber, servings, serving_size, serving_quantity, serving_unit, '', ''
		FROM own_foods WHERE user_id = ? ORDER BY used_at DESC, id DESC LIMIT ?`, uid, ownMax)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var f OwnFood
		if err := rows.Scan(append([]any{&f.ID}, f.fields()...)...); err != nil {
			return out, err
		}
		out.Own = append(out.Own, f)
	}
	return out, rows.Err()
}

func (s *FoodStore) DeleteOwn(uid, id int64) (int64, error) {
	res, err := s.db.Exec(`DELETE FROM own_foods WHERE id = ? AND user_id = ?`, id, uid)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}
