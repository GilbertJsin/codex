import express, { NextFunction, Request, Response } from "express";
import logger from "../logger";
import { maxMapBytes } from "../services/mapFiles";

// Reads the request body, which is the image file itself whatever type it claims, into req.body as a Buffer.
const mapUpload = (req: Request, res: Response, next: NextFunction) => {
    const maxBytes = maxMapBytes();
    express.raw({ type: () => true, limit: maxBytes })(req, res, (error?: any) => {
        if (error?.status === 413) {
            logger.info({ campaignID: req.params.campaignID, status: 413 }, `refused a map over ${maxBytes} bytes`);
            return res.status(413).json({ code: 'too_large', maxBytes });
        }
        if (error) return next(error);
        // the app's own parsers got to it first (JSON or a form), or there was no body at all
        if (!Buffer.isBuffer(req.body)) return res.status(415).json({ code: 'not_an_image' });
        return next();
    });
};

export default mapUpload;
