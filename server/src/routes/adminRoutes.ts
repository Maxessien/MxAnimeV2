import { Router } from "express";
import { cancelStage, cancelTask, getAllTasks } from "../controllers/adminControllers.js";
import verifyAdmin from "../utils/adminMiddleware.js";


const router = Router()

router.use(verifyAdmin)

router.get("/tasks", getAllTasks)
router.delete("/task/:id", cancelTask)
router.delete("/stage", cancelStage)

const adminRoutes = router

export default adminRoutes
