import rateLimit from 'express-rate-limit'
import logger from '../logger';

export const registerLimiter = rateLimit({
	windowMs: 60 * 60 * 1000, // 1 hour
	max: 10, // Limit each IP to 10 create account requests per `window` (here, per hour)
	message:
		'Too many accounts created from this IP, please try again after an hour',
	standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
	legacyHeaders: false, // Disable the `X-RateLimit-*` headers,
    handler: (request, response, next, options) => {
        logger.warn({ ip: request.ip, status: 429 }, `too many attempted registers per hour from ${request.ip}`);
        return response.status(options.statusCode).send(options.message);
    }
});

export const loginLimiter = rateLimit({
	windowMs: 60 * 60 * 1000, // 1 hour
	max: 100, // Limit each IP to 100 login requests per `window` (here, per hour)
	message:
		'Too many attempted logins from this IP, please try again after an hour',
	standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
	legacyHeaders: false, // Disable the `X-RateLimit-*` headers,
    handler: (request, response, next, options) => {
        logger.warn({ ip: request.ip, status: 429 }, `too many attempted logins per hour from ${request.ip}`);
        return response.status(options.statusCode).send(options.message);
    }
        
});

// For Torchlit's /api/auth/token and /api/auth/revoke. Every Torchlit request comes from Torchlit's one
// backend IP, so only failed client authentication (401 invalid_client) counts: refreshes and failed grants
// never do, and none of it spends the sign-in budget. Against guessing the client secret.
export const clientAuthLimiter = rateLimit({
	windowMs: 15 * 60 * 1000, // 15 minutes
	max: 10, // Limit each IP to 10 failed client authentications per `window`
	standardHeaders: true,
	legacyHeaders: false,
	skipSuccessfulRequests: true,
	requestWasSuccessful: (request, response) => response.statusCode !== 401,
	handler: (request, response, next, options) => {
		logger.warn({ ip: request.ip, status: 429 }, `too many failed client authentications from ${request.ip}`);
		// RFC 6749 section 5.2 has no rate limit error; temporarily_unavailable is its closest code
		response.set('Cache-Control', 'no-store');
		return response.status(options.statusCode).json({ error: 'temporarily_unavailable' });
	}
});
