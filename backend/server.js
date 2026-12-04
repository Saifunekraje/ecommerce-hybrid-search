import dns from "node:dns";
dns.setServers(["8.8.8.8", "8.8.4.4"]);
dns.setDefaultResultOrder("ipv4first");
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import rateLimit from "express-rate-limit";
import { MongoClient } from "mongodb";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// Feature 3: Rate Limiting (Max 30 requests per minute per IP)
const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again after a minute." },
});
app.use("/api/", apiLimiter);

// Input Sanitization Helper (Prevents oversized / injection payloads)
function sanitizeQuery(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/[\x00-\x1F\x7F<>]/g, "").trim().slice(0, 100);
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const client = new MongoClient(process.env.MONGODB_URI);

let collection;

// In-Memory Caches
const embeddingCache = new Map();
const parsedQueryCache = new Map();

async function connectDB() {
    await client.connect();
    const db = client.db("ecommerce_demo");
    collection = db.collection("products");
    console.log("Connected to MongoDB Atlas (ecommerce_demo)!");
}

async function getQueryEmbedding(text) {
    const key = text.toLowerCase().trim();
    if (embeddingCache.has(key)) {
        return { vector: embeddingCache.get(key), cacheHit: true };
    }

    const response = await ai.models.embedContent({
        model: "gemini-embedding-001",
        contents: text,
    });
    const vector = response.embeddings[0].values;
    embeddingCache.set(key, vector);
    return { vector, cacheHit: false };
}

// Feature 2 Support: AI Query Parser + Intent Classifier (exact vs conceptual)
async function parseNaturalQuery(rawQuery) {
    const key = rawQuery.toLowerCase().trim();
    if (parsedQueryCache.has(key)) {
        return { parsed: parsedQueryCache.get(key), parseCacheHit: true };
    }

    const prompt = `Analyze this e-commerce search query and extract structured filters.
Valid categories: Footwear, Electronics, Accessories, Fitness, Kitchen.
- category: matching valid category or empty string if none.
- maxPrice: numeric price ceiling if mentioned (e.g., 'under 2000' -> 2000), else 0.
- cleanQuery: core search keywords without price/filter phrases.
- intentType: "exact" if searching for a specific brand, model name, or SKU (e.g. "Keychron K2", "Sony", "Boldfit"); "conceptual" if describing a need, activity, or gift idea (e.g. "gift for programmer", "running shoes").

Query: "${rawQuery}"`;

    const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    cleanQuery: { type: Type.STRING },
                    category: { type: Type.STRING },
                    maxPrice: { type: Type.NUMBER },
                    intentType: { type: Type.STRING },
                },
                required: ["cleanQuery", "category", "maxPrice", "intentType"],
            },
        },
    });

    const parsed = JSON.parse(response.text);
    parsedQueryCache.set(key, parsed);
    return { parsed, parseCacheHit: false };
}

// 1. Pure Keyword Search ($search)
async function keywordSearch(query, { maxPrice, category, limit = 5 }) {
    const mustClauses = [
        {
            text: {
                query,
                path: ["name", "description", "brand", "category"],
                fuzzy: { maxEdits: 1 },
            },
        },
    ];

    const filterClauses = [];
    if (category) filterClauses.push({ text: { query: category, path: "category" } });
    if (maxPrice) filterClauses.push({ range: { path: "price", lte: Number(maxPrice) } });

    const results = await collection
        .aggregate([
            {
                $search: {
                    index: "ecommerce_text_index",
                    compound: {
                        must: mustClauses,
                        filter: filterClauses,
                    },
                },
            },
            { $limit: limit },
            {
                $project: {
                    _id: 1,
                    sku: 1,
                    name: 1,
                    category: 1,
                    brand: 1,
                    price: 1,
                    description: 1,
                    score: { $meta: "searchScore" },
                },
            },
        ])
        .toArray();

    return { results, cacheHit: false };
}

// 2. Pure Semantic Search ($vectorSearch + Pre-filtering + Cache)
async function semanticSearch(query, { maxPrice, category, limit = 5 }) {
    const { vector: queryVector, cacheHit } = await getQueryEmbedding(query);

    const filter = {};
    if (category) filter.category = category;
    if (maxPrice) filter.price = { $lte: Number(maxPrice) };

    const vectorStage = {
        index: "ecommerce_vector_index",
        path: "embedding",
        queryVector,
        numCandidates: 30,
        limit,
    };

    if (Object.keys(filter).length > 0) {
        vectorStage.filter = filter;
    }

    const results = await collection
        .aggregate([
            { $vectorSearch: vectorStage },
            {
                $project: {
                    _id: 1,
                    sku: 1,
                    name: 1,
                    category: 1,
                    brand: 1,
                    price: 1,
                    description: 1,
                    score: { $meta: "vectorSearchScore" },
                },
            },
        ])
        .toArray();

    return { results, cacheHit };
}

// Feature 2: Dynamic Weighted Hybrid Search (Vector + Keyword + Weighted RRF k=60)
async function hybridSearch(query, options) {
    const limit = options.limit || 5;
    const k = 60;

    // Adjust weights dynamically based on query intent
    const isExact = options.intentType === "exact";
    const vectorWeight = isExact ? 0.3 : 0.7;
    const keywordWeight = isExact ? 0.7 : 0.3;

    const [semanticOut, textOut] = await Promise.all([
        semanticSearch(query, { ...options, limit: 10 }),
        keywordSearch(query, { ...options, limit: 10 }),
    ]);

    const fusedMap = new Map();

    semanticOut.results.forEach((doc, idx) => {
        const id = doc._id.toString();
        fusedMap.set(id, {
            ...doc,
            rrfScore: vectorWeight * (1 / (k + idx + 1)),
            source: "Semantic",
        });
    });

    textOut.results.forEach((doc, idx) => {
        const id = doc._id.toString();
        const score = keywordWeight * (1 / (k + idx + 1));
        if (fusedMap.has(id)) {
            const existing = fusedMap.get(id);
            existing.rrfScore += score;
            existing.source = "Hybrid (Both)";
        } else {
            fusedMap.set(id, {
                ...doc,
                rrfScore: score,
                source: "Keyword",
            });
        }
    });

    const results = Array.from(fusedMap.values())
        .sort((a, b) => b.rrfScore - a.rrfScore)
        .slice(0, limit);

    return {
        results,
        cacheHit: semanticOut.cacheHit,
        weights: { vector: vectorWeight, keyword: keywordWeight },
    };
}

// Route 1: Unified Search Endpoint
app.get("/api/search", async (req, res) => {
    try {
        const cleanInput = sanitizeQuery(req.query.q);
        if (!cleanInput) {
            return res.status(400).json({ error: "Valid query parameter 'q' is required (max 100 chars)." });
        }

        const { mode = "hybrid", maxPrice, category, smartParse = "true", limit = 6 } = req.query;
        const startTime = performance.now();

        let effectiveQuery = cleanInput;
        let effectiveCategory = sanitizeQuery(category || "");
        let effectiveMaxPrice = maxPrice ? Math.max(0, Number(maxPrice)) : 0;
        let intentType = "conceptual";
        let parseCacheHit = false;

        if (smartParse === "true") {
            const parsedResult = await parseNaturalQuery(cleanInput);
            parseCacheHit = parsedResult.parseCacheHit;

            effectiveQuery = parsedResult.parsed.cleanQuery || cleanInput;
            intentType = parsedResult.parsed.intentType || "conceptual";
            if (!effectiveCategory && parsedResult.parsed.category) {
                effectiveCategory = parsedResult.parsed.category;
            }
            if (!effectiveMaxPrice && parsedResult.parsed.maxPrice > 0) {
                effectiveMaxPrice = parsedResult.parsed.maxPrice;
            }
        }

        let searchOut;
        const searchOptions = {
            maxPrice: effectiveMaxPrice || null,
            category: effectiveCategory || null,
            limit: Math.min(20, Math.max(1, Number(limit))),
            intentType,
        };

        if (mode === "keyword") {
            searchOut = await keywordSearch(effectiveQuery, searchOptions);
        } else if (mode === "semantic") {
            searchOut = await semanticSearch(effectiveQuery, searchOptions);
        } else {
            searchOut = await hybridSearch(effectiveQuery, searchOptions);
        }

        const latencyMs = Number((performance.now() - startTime).toFixed(2));

        res.json({
            query: cleanInput,
            effectiveQuery,
            mode,
            intentType,
            weights: searchOut.weights || null,
            cache: {
                embeddingHit: searchOut.cacheHit,
                parseHit: parseCacheHit,
            },
            filters: {
                maxPrice: effectiveMaxPrice || null,
                category: effectiveCategory || null,
            },
            latencyMs,
            count: searchOut.results.length,
            results: searchOut.results.map(({ _id, ...rest }) => rest),
        });
    } catch (error) {
        console.error("Search Error:", error);
        res.status(500).json({ error: "Search failed" });
    }
});

// Feature 1: Streaming AI Shopping Recommendation (SSE)
app.post("/api/recommend", async (req, res) => {
    try {
        const cleanInput = sanitizeQuery(req.body.query);
        const products = Array.isArray(req.body.products) ? req.body.products.slice(0, 3) : [];

        if (!cleanInput || products.length === 0) {
            return res.status(400).json({ error: "Query and top products are required." });
        }

        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");

        const productContext = products
            .map(
                (p, i) =>
                    `${i + 1}. ${p.name} (${p.brand}, ₹${p.price}) - ${p.description || ""}`
            )
            .join("\n");

        const prompt = `You are a concise, helpful e-commerce shopping assistant.
Based ONLY on these top matched products, give a short 2-3 sentence buying recommendation for the user's search query. Do not invent features or products not listed below.

User Query: "${cleanInput}"

Matched Products:
${productContext}`;

        const stream = await ai.models.generateContentStream({
            model: "gemini-3.5-flash-lite",
            contents: prompt,
        });

        for await (const chunk of stream) {
            if (chunk.text) {
                res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
            }
        }

        res.write("data: [DONE]\n\n");
        res.end();
    } catch (error) {
        console.error("Streaming Recommendation Error:", error);
        res.write(`data: ${JSON.stringify({ error: "Failed to generate recommendation." })}\n\n`);
        res.end();
    }
});

connectDB().then(() => {
    app.listen(5001, () => {
        console.log("Production E-Commerce Hybrid Search API running on port 5001");
    });
});