package controllers

import (
	"context"
	"log"

	"github.com/gin-gonic/gin"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
)

// grant is what goes with a session of an account, and the one place that decides it. On a server of one's
// own it is empty. A hosted service whose shop is closed limits nobody and makes no shop_id, but still says
// the one an account has: with it a new phone finds what was bought before. What cannot be read is left out:
// the phone keeps the shop_id it has, and no limit is the answer that takes nothing from anybody.
func (h *Handler) grant(ctx context.Context, user models.User) (g models.Grant) {
	if config.C == nil || !config.C.PhonesOnly {
		return g
	}
	var err error
	if !config.C.Shop {
		if g.ShopID, err = h.accounts.HeldShopID(ctx, user.ID); err != nil {
			log.Printf("shop id of account %d: %v", user.ID, err)
		}
		return g
	}
	if user.CreatedAt.IsZero() { // a refresh has only what its token says
		read, err := h.accounts.ByID(ctx, user.ID)
		if err != nil {
			log.Printf("grant of account %d: %v", user.ID, err)
			return g
		}
		user = read
	}
	// What an account made before the launch date has of its own is never counted.
	free := config.C.Free
	if from := config.C.RoutineLimitFrom; from.IsZero() || user.CreatedAt.IsZero() || user.CreatedAt.Before(from) {
		free.Programs, free.Exercises = nil, nil
	}
	if free != (models.FreeLimits{}) {
		g.FreeLimits = &free
	}
	if g.ShopID, err = h.accounts.ShopID(ctx, user.ID); err != nil {
		log.Printf("shop id of account %d: %v", user.ID, err)
	}
	return g
}

// MyGrant answers GET /me/grant: what goes with a session, without a new one. A phone whose session is from
// before the shop opened asks for its shop_id here. Renewing the session early for it would be a risk: where
// that answer is lost, the old refresh token is shown again only hours later and counts as stolen.
func (h *Handler) MyGrant(c *gin.Context) {
	utils.OK(c, h.grant(c.Request.Context(), models.User{ID: middleware.UserID(c)}))
}
