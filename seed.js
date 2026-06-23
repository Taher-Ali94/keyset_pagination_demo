import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import "dotenv/config";
import pool from "./src/config/db.js";
import {categories} from "./src/utils/categories.js";



const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TOTAL_ROWS = Number(process.env.SEED_COUNT || 200000);
const BATCH_SIZE = Number(process.env.SEED_BATCH_SIZE || 2000);

const adjectives = [
    "Premium", "Eco", "Smart", "Ultra", "Compact", "Modern", "Classic", "Portable",
    "Advanced", "Durable", "Elegant", "Essential", "Pro", "Lite", "Max", "Plus",
];
const nouns = [
    "Speaker", "Bottle", "Notebook", "Jacket", "Lamp", "Keyboard", "Backpack", "Mixer",
    "Monitor", "Headphones", "Shoes", "Chair", "Desk", "Watch", "Router", "Blender",
];
const suffixes = [
    "Series A", "Series X", "Mk II", "Edition", "Core", "Prime", "Flex", "Edge",
    "Nova", "Air", "One", "Go", "Studio", "Fusion", "Select", "360",
];

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}
function randomChoice(arr) {
    return arr[randomInt(0, arr.length - 1)];
}
function randomPrice() {
    return (Math.random() * 999 + 1).toFixed(2);
}
function randomCreatedAtInLastTwoYears() {
    const now = Date.now();
    const twoYearsMs = 1000 * 60 * 60 * 24 * 365 * 2;
    const ts = now - Math.floor(Math.random() * twoYearsMs);
    return new Date(ts);
}

function buildProduct(seedOrder) {
    const createdAt = randomCreatedAtInLastTwoYears();
    return {
        name: `${randomChoice(adjectives)} ${randomChoice(nouns)} ${randomChoice(suffixes)}`,
        category: randomChoice(categories),
        price: randomPrice(),
        created_at: createdAt,
        updated_at: createdAt,
        seed_order: seedOrder, // deterministic secondary tie-breaker for equal timestamps
    };
}

async function runSqlFile(fileName, client) {
    const filePath = path.join(__dirname, fileName);
    const sql = await fs.readFile(filePath, "utf-8");
    await client.query(sql);
}

async function seed() {
    if (!Number.isInteger(TOTAL_ROWS) || TOTAL_ROWS <= 0) {
        throw new Error("SEED_COUNT must be a positive integer");
    }
    if (!Number.isInteger(BATCH_SIZE) || BATCH_SIZE <= 0) {
        throw new Error("SEED_BATCH_SIZE must be a positive integer");
    }

    const start = Date.now();
    console.log(`Starting seed for ${TOTAL_ROWS} rows (batch size ${BATCH_SIZE})...`);

    const client = await pool.connect();

    try {
        // 1) Ensure schema exists
        console.log("Running schema.sql...");
        await runSqlFile("schema.sql", client);

        // Optional clean slate (comment out if you want append behavior)
        console.log("Truncating products table...");
        await client.query("TRUNCATE TABLE products RESTART IDENTITY");

        // 2) Generate all rows in memory
        console.log("Generating rows in memory...");
        const rows = [];
        for (let i = 0; i < TOTAL_ROWS; i++) {
            rows.push(buildProduct(i));
        }

        // 3) Sort before insertion:
        // created_at ASC then seed_order ASC.
        // Because id is BIGSERIAL and assigned in insert order, this aligns higher id with newer created_at.
        rows.sort((a, b) => {
            const t = a.created_at.getTime() - b.created_at.getTime();
            if (t !== 0) return t;
            return a.seed_order - b.seed_order;
        });

        console.log("Rows generated and sorted. Inserting in one transaction...");

        // 4) Bulk insert in batches within one transaction
        await client.query("BEGIN");

        for (let i = 0; i < rows.length; i += BATCH_SIZE) {
            const batch = rows.slice(i, i + BATCH_SIZE);

            const placeholders = [];
            const values = [];

            for (let j = 0; j < batch.length; j++) {
                const base = j * 5;
                placeholders.push(
                    `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`
                );
                values.push(
                    batch[j].name,
                    batch[j].category,
                    batch[j].price,
                    batch[j].created_at.toISOString(),
                    batch[j].updated_at.toISOString()
                );
            }

            await client.query(
                `
        INSERT INTO products (name, category, price, created_at, updated_at)
        VALUES ${placeholders.join(", ")}
        `,
                values
            );

            const inserted = Math.min(i + BATCH_SIZE, rows.length);
            console.log(`Inserted ${inserted}/${rows.length}`);
        }

        await client.query("COMMIT");
        console.log("Insert transaction committed.");

        // 5) Create indexes after seeding for faster overall load
        console.log("Running indexes.sql...");
        await runSqlFile("indexes.sql", client);

        const durationSec = ((Date.now() - start) / 1000).toFixed(2);
        console.log(`Seeding complete in ${durationSec}s`);
    } catch (err) {
        try {
            await client.query("ROLLBACK");
        } catch (_) { }
        console.error("Seeding failed:", err);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

seed();
export default seed;