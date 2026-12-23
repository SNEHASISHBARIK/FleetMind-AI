import organizationSettingsRoutes from './routes/organizationSettingsRoutes.js';
import auditHistoryRoutes from './routes/auditHistoryRoutes.js';
import notificationInboxRoutes from './routes/notificationInboxRoutes.js';
import costReportsRoutes from './routes/costReportsRoutes.js';
import maintenanceLiveRoutes from './routes/maintenanceLiveRoutes.js';
import fuelAnalyticsRoutes from './routes/fuelAnalyticsRoutes.js';
import fleetAnalyticsRoutes from './routes/fleetAnalyticsRoutes.js';
import predictionLiveRoutes from './routes/predictionLiveRoutes.js';
import workflowReviewRoutes from './routes/workflowReviewRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import routeRoutes from './routes/routeRoutes.js';
import trackingRoutes from './routes/trackingRoutes.js';
import shipmentRoutes from './routes/shipmentRoutes.js';
import driverRoutes from './routes/driverRoutes.js';
import vehicleRoutes from './routes/vehicleRoutes.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { rateLimit } from 'express-rate-limit';

import authRoutes from './routes/authRoutes.js';

import { corsOptions } from './config/cors.js';
import ApiResponse from './utils/ApiResponse.js';

import { notFound, errorHandler } from './middleware/errorMiddleware.js';

const app = express();

app.disable('x-powered-by');

// Security middleware
app.use(helmet());
app.use(cors(corsOptions));

// Request logging
// Exclude query strings, which may contain customer or driver names.
morgan.token('route', (req) => (req.route?.path ? req.baseUrl + req.route.path : 'unmatched'));
app.use(morgan(':method :route :status :response-time ms'));

// Rate limiting
app.use(
  '/api',
  rateLimit({
    // Allow dashboard and tracking polling across multiple tabs.
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many requests. Try again later.',
    },
  }),
);

// Request parsers
app.use(express.json({ limit: '1mb' }));
app.use(
  express.urlencoded({
    extended: true,
    limit: '1mb',
  }),
);

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/vehicles', vehicleRoutes);
app.use('/api/v1/drivers', driverRoutes);
app.use('/api/v1/shipments', shipmentRoutes);
app.use('/api/v1/tracking', trackingRoutes);
app.use('/api/v1/routes', routeRoutes);
app.use('/api/v1/ai', aiRoutes);
app.use('/api/v1/workflow-review', workflowReviewRoutes);
app.use('/api/v1/prediction-analysis', predictionLiveRoutes);
app.use('/api/v1/fleet-analytics', fleetAnalyticsRoutes);
app.use('/api/v1/fuel-analytics', fuelAnalyticsRoutes);
app.use('/api/v1/maintenance-live', maintenanceLiveRoutes);
app.use('/api/v1/cost-reports', costReportsRoutes);
app.use('/api/v1/notification-inbox', notificationInboxRoutes);
app.use('/api/v1/audit-history', auditHistoryRoutes);
app.use('/api/v1/organization-settings', organizationSettingsRoutes);

// Root route
app.get('/', (req, res) => {
  res.status(200).json(
    new ApiResponse(
      200,
      {
        application: 'FleetMind AI',
        version: '1.0.0',
      },
      'FleetMind AI Backend is running',
    ),
  );
});

// Health check
app.get('/api/v1/health', (req, res) => {
  res.status(200).json(
    new ApiResponse(
      200,
      {
        status: 'healthy',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
      },
      'Backend server is healthy',
    ),
  );
});

// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;
