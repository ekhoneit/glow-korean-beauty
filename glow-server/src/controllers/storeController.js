// src/controllers/store.controller.js
const prisma = require('../utils/db');
const { successResponse, errorResponse } = require('../utils/responseHandler');

// Text value for a column that cannot be null: missing or empty becomes ""
const txt = (v) => (v === undefined || v === null ? '' : String(v).trim());

// Validation utility function
const validateStoreData = (data) => {
    const errors = [];

    if (!txt(data.title)) {
        errors.push('Title is required');
    }

    if (!txt(data.address)) {
        errors.push('Address is required');
    }

    // Validate email format if provided
    if (data.email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(data.email)) {
            errors.push('Invalid email format');
        }
    }

    return errors;
};

// Create Store
const createStore = async (req, res) => {
    try {
        const { title, image, address, phone_number, email, google_mapLink, notice, open_time } = req.body;

        // Validate input data
        const validationErrors = validateStoreData(req.body);
        if (validationErrors.length > 0) {
            return errorResponse(res, validationErrors.join(', '), 400);
        }

        const newStore = await prisma.ourStore.create({
            data: {
                title: txt(title),
                image: txt(image),
                address: txt(address),
                phone_number: txt(phone_number),
                email: txt(email),
                google_mapLink: txt(google_mapLink),
                notice: txt(notice),
                open_time: txt(open_time),
            },
        });

        return successResponse(res, 'Store created successfully', newStore, 201);
    } catch (error) {
        console.error('Create store error:', error);

        // Handle Prisma-specific errors
        if (error.code === 'P2002') {
            return errorResponse(res, 'A store with similar details already exists', 409);
        }

        return errorResponse(res, 'Failed to create store', 500);
    }
};

// Get All Stores
const getAllStores = async (req, res) => {
    try {
        const storeData = await prisma.ourStore.findMany({
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                title: true,
                image: true,
                address: true,
                phone_number: true,
                email: true,
                google_mapLink: true,
                notice: true,
                open_time: true,
                createdAt: true,
                updatedAt: true,
            }
        });

        return successResponse(res, storeData);
    } catch (error) {
        console.error('Get all stores error:', error);
        return errorResponse(res, 'Failed to retrieve stores', 500);
    }
};

// Get Store by ID
const getStoreById = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (isNaN(id) || id <= 0) return errorResponse(res, 'Invalid ID format', 400);

        const storeData = await prisma.ourStore.findUnique({
            where: { id },
        });

        if (!storeData) return errorResponse(res, 'Store not found', 404);

        return successResponse(res, 'Store retrieved successfully', storeData);
    } catch (error) {
        console.error('Get store by ID error:', error);
        return errorResponse(res, 'Failed to retrieve store', 500);
    }
};

// Update Store
const updateStore = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (isNaN(id) || id <= 0) return errorResponse(res, 'Invalid ID format', 400);

        const { title, image, address, phone_number, email, google_mapLink, notice, open_time } = req.body;

        // Check if store exists
        const existingStore = await prisma.ourStore.findUnique({
            where: { id }
        });

        if (!existingStore) return errorResponse(res, 'Store not found', 404);

        // Validate required fields
        if (title !== undefined && txt(title) === '') {
            return errorResponse(res, 'Title cannot be empty', 400);
        }

        if (address !== undefined && txt(address) === '') {
            return errorResponse(res, 'Address cannot be empty', 400);
        }

        const updatedStore = await prisma.ourStore.update({
            where: { id },
            data: {
                title: title !== undefined ? txt(title) : existingStore.title,
                image: image !== undefined ? txt(image) : existingStore.image,
                address: address !== undefined ? txt(address) : existingStore.address,
                phone_number: phone_number !== undefined ? txt(phone_number) : existingStore.phone_number,
                email: email !== undefined ? txt(email) : existingStore.email,
                google_mapLink: google_mapLink !== undefined ? txt(google_mapLink) : existingStore.google_mapLink,
                notice: notice !== undefined ? txt(notice) : existingStore.notice,
                open_time: open_time !== undefined ? txt(open_time) : existingStore.open_time,
            },
        });

        return successResponse(res, 'Store updated successfully', updatedStore);
    } catch (error) {
        console.error('Update store error:', error);

        // Handle Prisma-specific errors
        if (error.code === 'P2025') {
            return errorResponse(res, 'Store not found', 404);
        }

        return errorResponse(res, 'Failed to update store', 500);
    }
};

// Delete Store
const deleteStore = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (isNaN(id) || id <= 0) return errorResponse(res, 'Invalid ID format', 400);

        // Check if store exists
        const existingStore = await prisma.ourStore.findUnique({
            where: { id }
        });

        if (!existingStore) return errorResponse(res, 'Store not found', 404);

        await prisma.ourStore.delete({
            where: { id }
        });

        return successResponse(res, 'Store deleted successfully');
    } catch (error) {
        console.error('Delete store error:', error);

        // Handle Prisma-specific errors
        if (error.code === 'P2025') {
            return errorResponse(res, 'Store not found', 404);
        }

        return errorResponse(res, 'Failed to delete store', 500);
    }
};

module.exports = {
    getAllStores,
    getStoreById,
    createStore,
    updateStore,
    deleteStore
};