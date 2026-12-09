import { NextFunction, Request, Response } from "express";
import { CLIENT_ERROR } from "./httpCodes.js";
import { getEnvWithThrow } from "./serverInit.js";
import jwt from "jsonwebtoken"

const ADMIN_KEY = getEnvWithThrow("ADMIN_KEY")

const verifyAdmin = (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers["authorization"]

  if (typeof header !== "string")
    return res.status(CLIENT_ERROR.UNAUTHORIZED).json("Authorisation header missing")

  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  if (!match)
    return res.status(CLIENT_ERROR.UNAUTHORIZED).json("Invalid admin token")

  const authToken = match[1].trim()
  if (!authToken)
    return res.status(CLIENT_ERROR.UNAUTHORIZED).json("Invalid admin token")

  try {
    jwt.verify(authToken, ADMIN_KEY)
    next()
  } catch {
    return res.status(CLIENT_ERROR.UNAUTHORIZED).json("Invalid admin token")
  }
}

export { verifyAdmin }
export default verifyAdmin
