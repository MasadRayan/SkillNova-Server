const express = require('express')
const app = express()
require('dotenv').config();
const cors = require('cors');
const port = process.env.PORT || 5000
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const admin = require("firebase-admin");
const stripe = require('stripe')(process.env.PAYMENT_KEY);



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
        const teachersCollections = client.db("SkillNova").collection('teachers');
        const classesCollection = client.db("SkillNova").collection('classes');
        const paymentsCollection = client.db("SkillNova").collection('payments');
        const assignmentsCollection = client.db("SkillNova").collection('assignments');
        const submittedAssignmentCollection = client.db("SkillNova").collection('submittedAssignment');
        const reviewsCollection = client.db("SkillNova").collection('reviews')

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

            try {
                const decoded = await admin.auth().verifyIdToken(token);
                req.decoded = decoded;
                next();
            } catch (err) {
                return res.status(403).send({ message: "Forbiddem Access" });
            }
        };

        // verifyAdmin..............................
        const verifyAdmin = async (req, res, next) => {
            const email = req.decoded.email;
            const query = { email }
            const user = await usersCollections.findOne(query);
            if (!user || user.role !== 'admin') {
                return res.status(403).send({ message: "Forbiddem Access" });
            }
            next();
        }

        // verify Teacher.............................
        const verifyTeacher = async (req, res, next) => {
            const email = req.decoded.email;
            const query = { email }
            const user = await usersCollections.findOne(query);
            if (!user || user.role !== 'teacher') {
                return res.status(403).send({ message: "Forbiddem Access" });
            }
            next();
        }

        // verifyStudent........................................
        const verifyStudent = async (req, res, next) => {
            const email = req.decoded.email;
            const query = { email }
            const user = await usersCollections.findOne(query);
            if (!user || user.role !== 'student') {
                return res.status(403).send({ message: "Forbiddem Access" });
            }
            next();
        }

        // Users Api..........................................
        app.get('/users/:email/role', verifyFBToken, async (req, res) => {
            const email = req.params.email;
            try {
                const user = await usersCollections.findOne(
                    { email: { $regex: `^${email}$`, $options: 'i' } },
                    { projection: { role: 1, _id: 0 } }
                );
                res.send({ role: user.role || 'student' });
            } catch {
                console.error(err);
                res.status(500).send({ error: 'Internal Server Error' });
            }
        });

        app.get('/users', verifyFBToken, verifyAdmin, async (req, res) => {
            try {
                const page = parseInt(req.query.page) || 0;
                const limit = 10;
                const skip = page * limit;

                const users = await usersCollections.find()
                    .skip(skip)
                    .limit(limit)
                    .toArray();

                const total = await usersCollections.estimatedDocumentCount();

                res.send({
                    total,
                    page,
                    limit,
                    data: users
                });
            } catch (error) {
                console.error("Error fetching users:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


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



        // teacher api........................................
        app.get('/teachers/pending', verifyFBToken, verifyAdmin, async (req, res) => {
            try {
                const page = parseInt(req.query.page) || 1; // default to page 1
                const limit = parseInt(req.query.limit) || 10; // default to 10 per page
                const skip = (page - 1) * limit;

                const [pendingTeachers, total] = await Promise.all([
                    teachersCollections.find({ status: { $in: ["pending", "rejected"] } })
                        .skip(skip)
                        .limit(limit)
                        .toArray(),
                    teachersCollections.countDocuments({ status: { $in: ["pending", "rejected"] } })
                ]);

                res.send({
                    total,
                    page,
                    limit,
                    pendingTeachers
                });
            } catch (error) {
                console.error("Error fetching pending teacher requests:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.post('/teachers', verifyFBToken, async (req, res) => {
            try {
                const { name, photo, email, experience, title, category } = req.body;

                if (!name || !photo || !email || !experience || !title || !category) {
                    return res.status(400).json({ success: false, message: 'All fields are required' });
                }

                const teacherRequest = {
                    name,
                    photo,
                    email,
                    experience,
                    title,
                    category,
                    status: "pending", // always start as pending
                    createdAt: new Date()
                };

                const result = await teachersCollections.insertOne(teacherRequest);

                res.send({
                    success: true,
                    message: "Teacher application submitted successfully",
                    insertedId: result.insertedId
                });
            } catch (error) {
                console.error("Error submitting teacher request:", error);
                res.status(500).json({ success: false, message: "Internal server error" });
            }
        });

        app.patch('/teachers/:id/status', verifyFBToken, verifyAdmin, async (req, res) => {
            const id = req.params.id;
            const { status } = req.body;

            try {
                const result = await teachersCollections.updateOne(
                    { _id: new ObjectId(id) },
                    {
                        $set: {
                            status: status,
                            updatedAt: new Date()
                        }
                    }
                );
                res.send(result);
            } catch (error) {
                console.error("Error updating teacher status:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/teacher/rejected', verifyFBToken, async (req, res) => {
            try {
                const email = req.query.email;

                const teacher = await teachersCollections.findOne({
                    email: email,
                    status: "rejected"
                });

                res.send({
                    rejected: true,
                    data: teacher
                });
            } catch (error) {
                console.error("Error checking rejected teacher:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.patch('/teacher/status/:email', async (req, res) => {
            try {
                const email = req.params.email;
                const { status } = req.body;

                const result = await teachersCollections.updateOne(
                    { email: email },
                    { $set: { status: status, updatedAt: new Date() } }
                );

                res.send(result);
            } catch (error) {
                console.error("Error updating teacher status:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });




        // classes api..................................................
        app.get('/classes', async (req, res) => {
            try {
                const email = req.query.email;
                const query = {};

                if (email) {
                    query.email = email;
                }

                const result = await classesCollection.find(query).toArray();
                res.send(result);
            } catch (error) {
                console.error("Error fetching classes:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/classes-paginated', async (req, res) => {
            try {
                const page = parseInt(req.query.page) || 0;
                const limit = 9;
                const skip = page * limit;

                const classes = await classesCollection.find()
                    .skip(skip)
                    .limit(limit)
                    .toArray();

                const total = await classesCollection.estimatedDocumentCount();

                res.send({
                    total,
                    page,
                    limit,
                    data: classes
                });
            } catch (error) {
                console.error("Error fetching paginated classes:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/my-class/:id', verifyFBToken, async (req, res) => {
            try {
                const id = req.params.id;
                const result = await classesCollection.findOne({ _id: new ObjectId(id) });
                res.send(result);
            } catch (error) {
                console.error("Error fetching class:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/myEnrolledClasses', verifyFBToken, async (req, res) => {
            try {
                const email = req.query.email;

                // get payment records for this student
                const payments = await paymentsCollection.find({
                    email: { $regex: `^${email}$`, $options: 'i' }
                }).toArray();

                // extract unique classIds
                const classIds = payments.map(p => new ObjectId(p.classId));

                if (!classIds.length) {
                    return res.send([]);
                }

                // now find the class data
                const enrolledClasses = await classesCollection.find({
                    _id: { $in: classIds }
                }).toArray();

                res.send(enrolledClasses);
            } catch (err) {
                console.error("Error fetching enrolled classes:", err);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        app.post('/classes', verifyFBToken, async (req, res) => {
            try {
                const newClass = req.body;


                newClass.totalEnrollment = 0;
                newClass.createdAt = new Date();

                const result = await classesCollection.insertOne(newClass);
                res.send(result);
            } catch (error) {
                console.error("Error adding new class:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.patch('/myClass/:id', verifyFBToken, async (req, res) => {
            try {
                const id = req.params.id;
                const updateData = req.body;

                const result = await classesCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: updateData }
                );

                res.send(result);
            } catch (error) {
                console.error("Error updating class:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.delete('/classes/:id', async (req, res) => {
            try {
                const id = req.params.id;

                const result = await classesCollection.deleteOne({ _id: new ObjectId(id) });
                res.send(result);
            } catch (error) {
                console.error("Error deleting class:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        // dashboard api.....................................
        app.get('/student/dashboard', verifyFBToken, verifyStudent, async (req, res) => {
            try {
                const email = req.query.email;

                if (!email) {
                    return res.status(400).send({ message: "Email query parameter is required" });
                }

                // Count how many classes enrolled (paymentsCollection)
                const enrolledCount = await paymentsCollection.countDocuments({ email: email });

                // Count how many assignments submitted (submittedAssignmentCollection)
                const submittedAssignmentsCount = await submittedAssignmentCollection.countDocuments({
                    submittedByEmail: email
                });

                res.send({
                    email,
                    totalClassesEnrolled: enrolledCount,
                    totalAssignmentsSubmitted: submittedAssignmentsCount
                });
            } catch (error) {
                console.error("Error fetching student dashboard data:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/teacher/dashboard', verifyFBToken, verifyTeacher, async (req, res) => {
            try {
                const email = req.query.email;

                // 1. Get all classes of this teacher
                const teacherClasses = await classesCollection.find({ email }).toArray();
                const classIds = teacherClasses.map(cls => cls._id.toString());

                const totalClassesAdded = teacherClasses.length;

                // 2. Get total assignments given for these classIds
                const totalAssignmentsGiven = await assignmentsCollection.countDocuments({
                    classId: { $in: classIds }
                });

                // 3. Get all payments for these classIds
                const payments = await paymentsCollection.find({
                    classId: { $in: classIds }
                }).toArray();

                const totalEnrollments = payments.length;

                // 4. Calculate total amount earned
                const totalAmountEarned = payments.reduce((acc, payment) => acc + parseInt(payment.amount), 0);

                res.send({
                    email,
                    totalClassesAdded,
                    totalAssignmentsGiven,
                    totalEnrollments,
                    totalAmountEarned
                });

            } catch (error) {
                console.error("Error fetching teacher dashboard data:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/admin/dashboard', verifyFBToken, verifyAdmin, async (req, res) => {
            try {
                // Total users
                const totalUsers = await usersCollections.estimatedDocumentCount();

                // Total classes
                const totalClasses = await classesCollection.estimatedDocumentCount();

                // Total assignments given
                const totalAssignments = await assignmentsCollection.estimatedDocumentCount();

                // Total assignments submitted
                const totalSubmittedAssignments = await submittedAssignmentCollection.estimatedDocumentCount();

                // Total enrollments (sum of totalEnrollment across all classes)
                const enrollmentAgg = await classesCollection.aggregate([
                    {
                        $group: {
                            _id: null,
                            total: { $sum: "$totalEnrollment" }
                        }
                    }
                ]).toArray();
                const totalEnrollments = enrollmentAgg[0]?.total || 0;

                // Total amount earned (sum of all payments.amount)
                const amountAgg = await paymentsCollection.aggregate([
                    {
                        $group: {
                            _id: null,
                            total: { $sum: { $toInt: "$amount" } }
                        }
                    }
                ]).toArray();
                const totalAmountEarned = amountAgg[0]?.total || 0;

                // Send final data
                res.send({
                    totalUsers,
                    totalClasses,
                    totalAssignments,
                    totalSubmittedAssignments,
                    totalEnrollments,
                    totalAmountEarned
                });
            } catch (error) {
                console.error("Error fetching admin overview:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });




        // Assignment api.....................................
        app.get('/assignments/:id', verifyFBToken, async (req, res) => {
            try {
                const classId = req.params.id;
                const page = parseInt(req.query.page) || 0;
                const limit = 10;
                const skip = page * limit;

                const assignments = await assignmentsCollection
                    .find({ classId: classId })
                    .skip(skip)
                    .limit(limit)
                    .toArray();

                // Get total count for pagination metadata
                const total = await assignmentsCollection.countDocuments({ classId: classId });

                res.send({
                    total,
                    page,
                    limit,
                    data: assignments
                });
            } catch (error) {
                console.error("Error fetching assignments:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        app.get('/submittedAssignments/:assignmentId', verifyFBToken, async (req, res) => {
            try {
                const assignmentId = req.params.assignmentId;
                const page = parseInt(req.query.page) || 0;
                const limit = 10;
                const skip = page * limit;

                const submissions = await submittedAssignmentCollection
                    .find({ assignmentId: assignmentId })
                    .skip(skip)
                    .limit(limit)
                    .toArray();

                const total = await submittedAssignmentCollection.countDocuments({ assignmentId: assignmentId });

                res.send({
                    total,
                    page,
                    limit,
                    data: submissions
                });
            } catch (error) {
                console.error("Error fetching submissions:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });



        app.post('/assignments', verifyFBToken, verifyTeacher, async (req, res) => {
            try {
                const assignmentData = req.body;
                const { classId } = assignmentData;

                // 1️⃣ Insert the new assignment
                const newAssignment = {
                    ...assignmentData,
                    createdAt: new Date()
                };
                const insertResult = await assignmentsCollection.insertOne(newAssignment);

                // 2️⃣ Update the totalAssignments count in the classes collection
                const updateResult = await classesCollection.updateOne(
                    { _id: new ObjectId(classId) },
                    { $inc: { totalAssignments: 1 } }
                );

                res.send({
                    message: "Assignment created and totalAssignments updated.",
                    insertResult,
                    updateResult
                });
            } catch (error) {
                console.error("Error creating assignment:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        app.post('/submitted-assignments', verifyFBToken, async (req, res) => {
            try {
                const submissionData = req.body;
                const classId = submissionData.classId;

                // Insert into submittedAssignmentCollection
                const newSubmission = {
                    ...submissionData,
                    createdAt: new Date()
                };
                const insertResult = await submittedAssignmentCollection.insertOne(newSubmission);

                // Increment totalSubmissions in classesCollection
                await classesCollection.updateOne(
                    { _id: new ObjectId(classId) },
                    { $inc: { totalSubmissions: 1 } }
                );

                res.send(insertResult);
            } catch (error) {
                console.error("Error submitting assignment:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });



        // payment............................................
        app.get('/payments', verifyFBToken, async (req, res) => {
            try {
                const email = req.query.email;

                const payments = await paymentsCollection.find({
                    email: { $regex: `^${email}$`, $options: 'i' }
                }).toArray();


                res.send(payments);
            } catch (err) {
                console.error("Error fetching payments:", err);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        app.get('/payment-history/:email', verifyFBToken, verifyStudent,  async (req, res) => {
            try {
                const email = req.params.email;

                // 1️⃣ Get all payments for this email
                const payments = await paymentsCollection.find({
                    email: { $regex: `^${email}$`, $options: 'i' }
                }).toArray();

                // 2️⃣ For each payment, get the class data
                const detailedPayments = await Promise.all(payments.map(async (payment) => {
                    const classData = await classesCollection.findOne({
                        _id: new ObjectId(payment.classId)
                    });

                    return {
                        ...payment,
                        classInfo: classData
                    };
                }));

                res.send(detailedPayments);
            } catch (err) {
                console.error("Error fetching payment history with class info:", err);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        app.post('/create-payment-intent', async (req, res) => {
            const priceInCent = req.body.priceInCent
            try {
                const paymentIntent = await stripe.paymentIntents.create({
                    amount: priceInCent,
                    currency: 'usd',
                    payment_method_types: ['card'],
                });
                res.json({ clientSecret: paymentIntent.client_secret });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        app.post('/payments', verifyFBToken, async (req, res) => {
            try {
                const paymentData = req.body;
                const { classId } = paymentData;

                // 1️⃣ Store payment in paymentsCollection
                const paymentResult = await paymentsCollection.insertOne({
                    ...paymentData,
                    paidAtString: new Date().toISOString,
                    paidAt: new Date()
                });

                // 2️⃣ Increment totalEnrollment of that class
                const updateResult = await classesCollection.updateOne(
                    { _id: new ObjectId(classId) },
                    {
                        $inc: {
                            totalEnrollment: 1
                        }
                    }
                );

                res.send({
                    paymentInserted: paymentResult.insertedId,
                    enrollmentUpdated: updateResult.modifiedCount > 0
                });
            } catch (error) {
                console.error("Error recording payment & updating enrollment:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        // review...........................................
        app.post('/reviews', verifyFBToken, async (req, res) => {
            try {
                const reviewData = req.body;
                const { classId } = reviewData;

                // 1️⃣ Insert the review
                const newReview = {
                    ...reviewData,
                    createdAt: new Date()
                };
                const reviewResult = await reviewsCollection.insertOne(newReview);

                // 2️⃣ Increment rating in classesCollection
                const updateResult = await classesCollection.updateOne(
                    { _id: new ObjectId(classId) },
                    {
                        $inc: { rating: 1 }
                    }
                );

                res.send({
                    reviewInsertResult: reviewResult,
                    classUpdateResult: updateResult
                });

            } catch (error) {
                console.error("Error adding review & updating class:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        app.get('/reviews', async (req, res) => {
            const result = await reviewsCollection.find().toArray();
            res.send(result)
        })


        // aggregate data.........................................
        app.get('/dashboard/overview', async (req, res) => {
            try {
                // total users
                const totalUsers = await usersCollections.countDocuments();

                // total classes
                const totalClasses = await classesCollection.countDocuments();

                // total enrollments (sum of all classes' totalEnrollment)
                const enrollmentAgg = await classesCollection.aggregate([
                    {
                        $group: {
                            _id: null,
                            total: { $sum: "$totalEnrollment" }
                        }
                    }
                ]).toArray();

                const totalEnrollments = enrollmentAgg[0]?.total || 0;

                res.send({
                    totalUsers,
                    totalClasses,
                    totalEnrollments
                });
            } catch (error) {
                console.error("Error fetching dashboard data:", error);
                res.status(500).send({ message: "Internal server error" });
            }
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