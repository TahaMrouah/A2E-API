
import Property from "../models/property.js";

// ========================================
// GET ALL PROPERTIES
// ========================================


export const getProperties = async (req, res) => {
    try {
        const properties = await Property.find()
            .sort({
                isPinned: -1,
                displayOrder: 1,
                createdAt: -1,
            })
            .allowDiskUse(true);

        res.status(200).json(properties);
    } catch (error) {
        console.error("Error getting properties:", error);

        res.status(500).json({
            message: "Erreur lors du chargement des propriétés.",
        });
    }
};


// ========================================
// GET ONE PROPERTY
// ========================================

export const getProperty = async (req, res) => {
    try {
        const property = await Property.findById(
            req.params.id
        );

        if (!property) {
            return res.status(404).json({
                message: "Property not found",
            });
        }

        res.status(200).json(property);
    } catch (error) {
        console.error(
            "Error getting property:",
            error
        );

        res.status(500).json({
            message: "Failed to get property",
            error: error.message,
        });
    }
};

// ========================================
// CREATE PROPERTY
// ========================================

export const createProperty = async (req, res) => {
    try {
        const property = await Property.create(
            req.body
        );

        res.status(201).json(property);
    } catch (error) {
        console.error(
            "Error creating property:",
            error
        );

        res.status(400).json({
            message: "Failed to create property",
            error: error.message,
        });
    }
};

// ========================================
// UPDATE PROPERTY
// ========================================

export const updateProperty = async (req, res) => {
    try {
        const property =
            await Property.findByIdAndUpdate(
                req.params.id,
                req.body,
                {
                    new: true,
                    runValidators: true,
                }
            );

        if (!property) {
            return res.status(404).json({
                message: "Property not found",
            });
        }

        res.status(200).json(property);
    } catch (error) {
        console.error(
            "Error updating property:",
            error
        );

        res.status(400).json({
            message: "Failed to update property",
            error: error.message,
        });
    }
};

// ========================================
// DELETE PROPERTY
// ========================================

export const deleteProperty = async (req, res) => {
    try {
        const property =
            await Property.findByIdAndDelete(
                req.params.id
            );

        if (!property) {
            return res.status(404).json({
                message: "Property not found",
            });
        }

        res.status(200).json({
            message:
                "Property deleted successfully",
            property,
        });
    } catch (error) {
        console.error(
            "Error deleting property:",
            error
        );

        res.status(500).json({
            message: "Failed to delete property",
            error: error.message,
        });
    }
};


// ========================================
// UPDATE PROPERTY RANKING
// ADMIN ONLY — BATCH UPDATE
// ========================================

export const updatePropertyRanking = async (req, res) => {
    try {
        const { pinnedIds, unpinnedIds } = req.body;

        if (
            !Array.isArray(pinnedIds) ||
            !Array.isArray(unpinnedIds)
        ) {
            return res.status(400).json({
                message: "Both ranking lists must be arrays.",
            });
        }

        const allIds = [...pinnedIds, ...unpinnedIds];

        // Prevent duplicate IDs
        if (new Set(allIds).size !== allIds.length) {
            return res.status(400).json({
                message: "Duplicate property IDs are not allowed.",
            });
        }

        // Validate MongoDB IDs
        if (!allIds.every(id => mongoose.isValidObjectId(id))) {
            return res.status(400).json({
                message: "One or more property IDs are invalid.",
            });
        }

        // Make sure every submitted property exists
        const existingCount = await Property.countDocuments({
            _id: { $in: allIds },
        });

        if (existingCount !== allIds.length) {
            return res.status(400).json({
                message: "Some properties do not exist.",
            });
        }

        const operations = [
            ...pinnedIds.map((id, index) => ({
                updateOne: {
                    filter: { _id: id },
                    update: {
                        $set: {
                            isPinned: true,
                            displayOrder: index,
                        },
                    },
                },
            })),

            ...unpinnedIds.map((id, index) => ({
                updateOne: {
                    filter: { _id: id },
                    update: {
                        $set: {
                            isPinned: false,
                            displayOrder: index,
                        },
                    },
                },
            })),
        ];

        if (operations.length > 0) {
            await Property.bulkWrite(operations);
        }

        const properties = await Property.find().sort({
            isPinned: -1,
            displayOrder: 1,
            createdAt: -1,
        });

        res.status(200).json({
            message: "Property ranking updated successfully.",
            properties,
        });

    } catch (error) {
        console.error("Ranking update error:", error);

        res.status(500).json({
            message: "Failed to update property ranking.",
        });
    }
};
