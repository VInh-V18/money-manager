import express from "express";
import rateLimit from "express-rate-limit";
import * as ctrl from "../controllers/pushController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "../validations/pushValidation.js";

const router = express.Router();
router.use(protectedRoute);

const testLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `u:${req.user.id}`,
  skip: () => process.env.NODE_ENV === "test",
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Gửi thử quá nhiều lần, hãy thử lại sau" },
});

router.get("/config", ctrl.config);
router.post("/subscriptions", validate(pushSubscribeSchema), ctrl.subscribe);
router.delete("/subscriptions", validate(pushUnsubscribeSchema), ctrl.unsubscribe);
router.post("/test", testLimiter, ctrl.test);

export default router;
