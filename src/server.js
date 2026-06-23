import express from "express";
import cors from "cors";
import "dotenv/config";
import pool from "./config/db.js";
import productsRouter from "./routes/products.routes.js";


const PORT = process.env.PORT || 3000;

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/api",productsRouter);



const server =app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
})

const shutdown = async (signal) => { 
    console.log(`${signal} received. Shutting down gracefully...`);
    server.close(async () => {
        try {
            await pool.end();
            console.log("DB pool closed");
            process.exit(0);
        } catch (err) {
            console.error("Error closing pool", err);
            process.exit(1);
        }
    });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
