package middleware

import "github.com/gin-gonic/gin"

// NoStore keeps every answer out of any cache, the unknown paths too: much of it is one person's, and a
// cache in front (Firebase Hosting) would also keep a 404 for minutes. A handler whose answer may be kept
// says so itself.
func NoStore() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Next()
	}
}
