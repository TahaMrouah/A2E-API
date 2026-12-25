
import mongoose from "mongoose";
import dotenv from "dotenv";
import readline from "readline";

dotenv.config();

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (question) =>
  new Promise((resolve) => rl.question(question, resolve));

async function deleteProperty() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    console.log("\nConnected to MongoDB.");

    const properties = mongoose.connection.collection("properties");

    // Display all properties
    const allProperties = await properties.find(
      {},
      {
        projection: {
          title: 1,
          price: 1,
          address: 1,
          city: 1,
          location: 1,
          createdAt: 1,
        },
      }
    ).sort({ createdAt: -1 }).toArray();

    if (allProperties.length === 0) {
      console.log("No properties found.");
      return;
    }

    console.log(`\nFound ${allProperties.length} properties:\n`);

    allProperties.forEach((property, index) => {
      console.log("----------------------------------");
      console.log(`NUMBER: ${index + 1}`);
      console.log("TITLE:", property.title || "No title");
      console.log("PRICE:", property.price ?? "Unknown");
      console.log("ADDRESS:", property.address || "Unknown");
      console.log("CITY:", property.city || "Unknown");
      console.log("LOCATION:", property.location || "Unknown");
      console.log("ID:", property._id.toString());
      console.log("CREATED:", property.createdAt || "Unknown");
    });

    console.log("----------------------------------");

    const answer = await ask(
      "\nEnter the NUMBER of the property you want to delete (0 to cancel): "
    );

    const selectedNumber = Number(answer);

    if (
      !Number.isInteger(selectedNumber) ||
      selectedNumber < 1 ||
      selectedNumber > allProperties.length
    ) {
      console.log("Deletion cancelled or invalid selection.");
      return;
    }

    const selectedProperty = allProperties[selectedNumber - 1];

    console.log("\nYOU SELECTED:");
    console.log("Title:", selectedProperty.title);
    console.log("Price:", selectedProperty.price);
    console.log("ID:", selectedProperty._id.toString());

    const confirmation = await ask(
      '\nType DELETE to permanently delete this exact property: '
    );

    if (confirmation !== "DELETE") {
      console.log("Deletion cancelled.");
      return;
    }

    const result = await properties.deleteOne({
      _id: selectedProperty._id,
    });

    console.log(
      result.deletedCount === 1
        ? "\nProperty successfully deleted."
        : "\nProperty was not deleted."
    );

  } catch (error) {
    console.error("Error:", error.message);
  } finally {
    rl.close();
    await mongoose.disconnect();
  }
}

deleteProperty();
