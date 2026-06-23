import pool from "../config/db.js";
import { categories, categorySet } from "../utils/categories.js";


const parseLimit = (rawLimit) => {
    const limit = Math.min(Number(rawLimit) || 20, 100);
    return limit;
}

const getProducts = async (req, res) => {
    try {
        const { category, limit: rawLimit, cursorCreatedAt, cursorId, } = req.query;
        const limit = parseLimit(rawLimit);

        if (category && !categorySet.has(category)) {
            return res.status(400).json({ error: "Invalid category" });
        }

        if ((cursorCreatedAt !== undefined && cursorId === undefined) ||
            (cursorCreatedAt === undefined && cursorId !== undefined)) {
            return res.status(400).json({ error: "Both cursorCreatedAt and cursorId must be provided together" });
        }

        const fetchLimit = limit + 1;

        const query = `
                        SELECT *
                        FROM products
                        WHERE
                            ($1::text IS NULL OR category = $1)
                            AND (
                            $2::timestamptz IS NULL
                            OR (
                                created_at < $2
                                OR (created_at = $2 AND id < $3)
                            )
                            )
                        ORDER BY created_at DESC, id DESC
                        LIMIT $4
                        `;

        const values = [
            category,
            cursorCreatedAt,
            cursorId,
            fetchLimit,
        ];

        const { rows } = await pool.query(query, values);
        const hasMore = rows.length > limit;
        const data = hasMore ? rows.slice(0, limit) : rows;


        let nextCursor = null;

        if (data.length > 0) {
            const last = data[data.length - 1];
            nextCursor = {
                createdAt: last.created_at,
                id: Number(last.id),
            };
        }

        return res.json({
            data,
            nextCursor,
            hasMore,
        });

    } catch (error) {
        console.error("Error fetching products:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

const getProductById = async (req, res) => {
    try {
        const { id } = req.params;
        const query = `SELECT id, name, category, price, created_at, updated_at FROM products WHERE id = $1`;
        const { rows } = await pool.query(query, [id]);

        if (rows.length === 0) {
            return res.status(404).json({ error: "Product not found" });
        }

        return res.json(rows[0]);
    } catch (error) {
        console.error("Error fetching product:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

const createProduct = async (req, res) => {
    try {
        const { name, category, price } = req.body;

        if (name === undefined || category === undefined || price === undefined) {
            return res.status(400).json({ error: "Missing required fields" });
        }

        if (price !== undefined && (isNaN(price) || Number(price) < 0)) {
            return res.status(400).json({
                error: "Price must be a non-negative number",
            });
        }

        if (category !== undefined && !categorySet.has(category)) {
            return res.status(400).json({
                error: "Invalid category",
            });
        }

        const query = `INSERT INTO products (name, category, price) VALUES ($1, $2, $3) RETURNING id, name, category, price, created_at, updated_at`;
        const values = [name, category, price];

        const { rows } = await pool.query(query, values);

        res.status(201).json(rows[0]);

    } catch (error) {
        console.error("Error creating product:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

const updateProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, category, price } = req.body;

        if (id === undefined) {
            return res.status(400).json({ error: "Product ID is required" });
        }

        if (name === undefined && category === undefined && price === undefined) {
            return res.status(400).json({ error: "At least one field (name, category, price) must be provided for update" });
        }

        if (price !== undefined && (isNaN(price) || Number(price) < 0)) {
            return res.status(400).json({
                error: "Price must be a non-negative number",
            });
        }

        if (category !== undefined && !categorySet.has(category)) {
            return res.status(400).json({ error: "Invalid category" });
        }

        const query = `UPDATE products
                        SET
                            name = COALESCE($1, name),
                            category = COALESCE($2, category),
                            price = COALESCE($3, price),
                            updated_at = NOW()
                        WHERE id = $4
                        RETURNING id, name, category, price, created_at, updated_at`;
        const values = [name, category, price, id];

        const { rows } = await pool.query(query, values);

        if (rows.length === 0) {
            return res.status(404).json({ error: "Product not found" });
        }

        res.json(rows[0]);

    } catch (error) {
        console.error("Error updating product:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

const deleteProduct = async (req, res) => {
    try {
        const { id } = req.params;

        if (id === undefined) {
            return res.status(400).json({ error: "Product ID is required" });
        }

        const query = `DELETE FROM products WHERE id = $1`;
        const values = [id];
        const result = await pool.query(query, values);

        if (result.rowCount === 0) {
            return res.status(404).json({ error: "Product not found" });
        }

        res.status(204).send();

    } catch (error) {
        console.error("Error deleting product:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

const getCategories = (req, res) => {
    return res.json({ data: categories });
}

export { getProducts, getProductById, createProduct, updateProduct, deleteProduct, getCategories };