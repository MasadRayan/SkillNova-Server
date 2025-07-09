const express = require('express')
const app = express()
require('dotenv').config();
const cors = require('cors');
const port = process.env.PORT || 5000
const { MongoClient, ServerApiVersion } = require('mongodb');
const admin = require("firebase-admin");



// Middleware
app.use(cors());
app.use(express.json());



const serviceAccount = require("./firebase_key.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});



const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.df8vtvh.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;


const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        await client.connect();

        const usersCollections = client.db("SkillNova").collection('users');

        // custome Middleware...........................
         const verifyFBToken = async (req, res, next) => {
            const authHeader = req.headers.authorization;

            if (!authHeader || !authHeader.startsWith("Bearer ")) {
                return res.status(401).send({ message: "Unauthorized: No token provided" });
            }

            const token = authHeader.split(" ")[1];
            if (!token) {
                return res.status(401).send({ message: "Unauthorized: No token provided" });
            }

            // verify the token

            try {
                const decoded = await admin.auth().verifyIdToken(token);
                req.decoded = decoded;
                next();
            } catch (err) {
                return res.status(403).send({ message: "Forbiddem Access" });
            }
        };

        // Users Api..........................................
        app.post('/users', async (req, res) => {
            const email = req.body.email;
            const userExists = await usersCollections.findOne({ email })
            if (userExists) {
                return res.status(200).send({ message: "User already exists", inserted: false });
            }
            const user = req.body
            const result = await usersCollections.insertOne(user);
            res.send(result)
        })

        app.patch('/users/role/:email', async (req, res) => {
            const email = req.params.email;
            const { role } = req.body;

            const result = await usersCollections.updateOne(
                { email: email },
                { $set: { role: role } }
            );

            res.send(result);
        });



        // Send a ping to confirm a successful connection
        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {

    }
}
run().catch(console.dir);


app.get('/', (req, res) => {
    res.send('The Skill Nova in running!')
})

app.listen(port, () => {
    console.log(`Example app listening on port ${port}`)
})