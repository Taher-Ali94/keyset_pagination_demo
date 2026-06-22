import { Pool } from 'pg';
import "dotenv/config.js";

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },

    // Pool tuning
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,

    // Helps keep TCP connection healthy through NAT/LB layers
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
});

export default pool;

