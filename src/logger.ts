import pino from 'pino';
import dotenv from "dotenv";

dotenv.config();

export default pino({
    timestamp: pino.stdTimeFunctions.isoTime,
    level: process.env.PINO_LOG_LEVEL || 'info',
    // pino itself does this only for 'err'; any other key would log an Error as {}
    serializers: { error: pino.stdSerializers.err },
});