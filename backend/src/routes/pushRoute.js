/** Route /api/push: dang ky / huy thiet bi nhan thong bao day (Web Push cua trinh duyet, FCM cua app), gui thu. */

import express from "express";
import * as ctrl from "../controllers/pushController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "../validations/pushValidation.js";

const router = express.Router();
router.use(protectedRoute);

const testLimiter = createRateLimiter({
  name: "push-test",
  windowMs: HOUR,
  limit: 10,
  key: byUser,
  message: "Gửi thử quá nhiều lần, hãy thử lại sau",
});

// Khoa VAPID cong khai + push nao da bat tren may chu
router.get("/config", ctrl.config);
// Dang ky thiet bi nhan thong bao day (Web Push / FCM)
router.post("/subscriptions", validate(pushSubscribeSchema), ctrl.subscribe);
// Huy dang ky thong bao day cua thiet bi
router.delete("/subscriptions", validate(pushUnsubscribeSchema), ctrl.unsubscribe);
// Gui thong bao day thu toi moi thiet bi cua toi
router.post("/test", testLimiter, ctrl.test);

export default router;
