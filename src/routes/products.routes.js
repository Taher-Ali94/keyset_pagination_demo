import { Router } from "express";
import { getProducts, createProduct, updateProduct, deleteProduct, getProductById, getCategories } from "../controllers/products.controller.js";

const productsRouter = Router();

productsRouter.get("/products", getProducts);
productsRouter.get("/products/:id", getProductById);
productsRouter.post("/products", createProduct);
productsRouter.put("/products/:id", updateProduct);
productsRouter.delete("/products/:id", deleteProduct);

productsRouter.get("/categories", getCategories);

export default productsRouter;
