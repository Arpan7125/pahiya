const mongoose = require('mongoose');

const rideSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'user',
        required: true
    },
    captain: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'captain',
    },
    pickup: {
        type: String,
        required: true,
    },
    destination: {
        type: String,
        required: true,
    },
    vehicleType: {
        type: String,
        required: true
    },
    luggage: {
        type: {
            type: String,
            enum: ['small', 'medium', 'large', 'premium'],
            required: true
        },
        dimensions: {
            length: { type: Number },
            width: { type: Number },
            height: { type: Number },
        },
    },
    baseFare: {
        type: Number,
        required: true
    },
    totalFare: {
        type: Number,
        required: true
    },
    status: {
        type: String,
        enum: ['pending', 'accepted', 'ongoing', 'completed', 'cancelled'],
        default: 'pending',
    },
    duration: {
        type: Number,
    }, // in seconds
    distance: {
        type: Number,
    }, // in meters
    paymentID: {
        type: String,
    },
    orderId: {
        type: String,
    },
    signature: {
        type: String,
    },
    otp: {
        type: String,
        select: false,
        required: true,
    },
});

module.exports = mongoose.model('ride', rideSchema);