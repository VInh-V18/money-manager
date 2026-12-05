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

router.get("/config", ctrl.config);
router.post("/subscriptions", validate(pushSubscribeSchema), ctrl.subscribe);
router.delete("/subscriptions", validate(pushUnsubscribeSchema), ctrl.unsubscribe);
router.post("/test", testLimiter, ctrl.test);

export default router;
