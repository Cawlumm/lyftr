package stores

import (
	"database/sql/driver"
	"fmt"
	"strings"

	sqlite "modernc.org/sqlite"
)

// fold is the lowercase both sides of a search go through: Go's strings.ToLower, which
// knows every alphabet, registered as a deterministic SQL function. SQLite's lower() and
// LIKE fold only A to Z, so a stored "Жим лёжа" kept its capital letters while the query
// was lowered in Go — the two never matched. fold(NULL) is NULL.
func init() {
	sqlite.MustRegisterDeterministicScalarFunction("fold", 1, func(_ *sqlite.FunctionContext, args []driver.Value) (driver.Value, error) {
		switch v := args[0].(type) {
		case nil:
			return nil, nil
		case string:
			return strings.ToLower(v), nil
		default:
			return strings.ToLower(fmt.Sprint(v)), nil
		}
	})
}
