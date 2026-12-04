import dns from "node:dns";
dns.setServers(["8.8.8.8", "8.8.4.4"]);

import dotenv from "dotenv";
import { MongoClient } from "mongodb";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const client = new MongoClient(process.env.MONGODB_URI);

const products = [
    {
        sku: "SHOE-001",
        name: "Nike Air Zoom Pegasus 40",
        category: "Footwear",
        brand: "Nike",
        price: 8995,
        description: "Lightweight breathable running shoes with responsive foam cushioning for daily marathon training and road jogging."
    },
    {
        sku: "SHOE-002",
        name: "Adidas Ultraboost Light",
        category: "Footwear",
        brand: "Adidas",
        price: 11999,
        description: "High-energy return athletic sneakers designed for long-distance runners seeking maximum comfort and arch support."
    },
    {
        sku: "SHOE-003",
        name: "Campus First Running Shoes",
        category: "Footwear",
        brand: "Campus",
        price: 1499,
        description: "Affordable budget sports shoes for morning walks, gym workouts, and casual everyday wear."
    },
    {
        sku: "TECH-001",
        name: "Sony WH-1000XM5 Wireless Headphones",
        category: "Electronics",
        brand: "Sony",
        price: 26990,
        description: "Industry-leading active noise cancelling over-ear Bluetooth headphones with 30-hour battery life for deep focus and travel."
    },
    {
        sku: "TECH-002",
        name: "boAt Rockerz 450 Pro",
        category: "Electronics",
        brand: "boAt",
        price: 1799,
        description: "Budget wireless on-ear headset with deep bass, lightweight design, and 70 hours playback for students."
    },
    {
        sku: "TECH-003",
        name: "Garmin Forerunner 255",
        category: "Electronics",
        brand: "Garmin",
        price: 32990,
        description: "Waterproof GPS running smartwatch with heart rate monitoring, sleep tracking, and triathlon training metrics."
    },
    {
        sku: "TECH-004",
        name: "Noise ColorFit Pro 4",
        category: "Electronics",
        brand: "Noise",
        price: 2499,
        description: "IP68 water-resistant fitness tracker watch with Bluetooth calling, SpO2 monitor, and 100 sports modes."
    },
    {
        sku: "TECH-005",
        name: "Keychron K2 Mechanical Keyboard",
        category: "Electronics",
        brand: "Keychron",
        price: 8499,
        description: "Compact 75% wireless tactile mechanical keyboard with RGB backlight, ideal for software developers and programmers."
    },
    {
        sku: "TECH-006",
        name: "Logitech MX Master 3S",
        category: "Electronics",
        brand: "Logitech",
        price: 9495,
        description: "Ergonomic wireless productivity mouse with ultra-fast MagSpeed scrolling and silent clicks for coding and video editing."
    },
    {
        sku: "BAG-001",
        name: "Wildcraft Wiki 32L Laptop Backpack",
        category: "Accessories",
        brand: "Wildcraft",
        price: 1899,
        description: "Water-resistant college and office travel bag with padded 15.6-inch laptop compartment and rain cover."
    },
    {
        sku: "BAG-002",
        name: "Peak Design Everyday Backpack 20L",
        category: "Accessories",
        brand: "Peak Design",
        price: 22500,
        description: "Weatherproof camera and tech commuter rucksack with customizable dividers for photographers and digital nomads."
    },
    {
        sku: "FIT-001",
        name: "Boldfit Yoga Mat 6mm EVA",
        category: "Fitness",
        brand: "Boldfit",
        price: 699,
        description: "Anti-slip sweat-resistant exercise mat with carrying strap for home workouts, stretching, and pilates."
    },
    {
        sku: "FIT-002",
        name: "MuscleBlaze Biozyme Performance Whey",
        category: "Fitness",
        brand: "MuscleBlaze",
        price: 4299,
        description: "High-protein post-workout muscle recovery supplement powder with enhanced absorption for strength training."
    },
    {
        sku: "KIT-001",
        name: "Milton Thermosteel Flip Lid Flask 1000ml",
        category: "Kitchen",
        brand: "Milton",
        price: 999,
        description: "Insulated stainless steel water bottle that keeps beverages hot or cold for 24 hours during office or gym sessions."
    },
    {
        sku: "KIT-002",
        name: "Agaro Regency Espresso Coffee Maker",
        category: "Kitchen",
        brand: "Agaro",
        price: 8999,
        description: "15-bar pressure home barista machine with milk frother wand for brewing espresso, cappuccino, and black coffee."
    }
];

async function getEmbedding(text) {
    const response = await ai.models.embedContent({
        model: "gemini-embedding-001",
        contents: text,
    });
    return response.embeddings[0].values;
}

async function seedDatabase() {
    try {
        await client.connect();
        console.log("Connected to MongoDB Atlas!");

        const db = client.db("ecommerce_demo");
        const collection = db.collection("products");

        await collection.deleteMany({});
        console.log("Cleared old product records.");

        for (let i = 0; i < products.length; i++) {
            const p = products[i];
            const textToEmbed = `${p.name} | Category: ${p.category} | Brand: ${p.brand} | Price: INR ${p.price} | ${p.description}`;
            const vector = await getEmbedding(textToEmbed);

            await collection.insertOne({
                ...p,
                embedding: vector,
            });

            console.log(`Indexed [${i + 1}/${products.length}]: ${p.sku} - ${p.name}`);
        }

        console.log("Seeding completed successfully!");
    } catch (error) {
        console.error("Seeding Error:", error);
    } finally {
        await client.close();
    }
}

seedDatabase();