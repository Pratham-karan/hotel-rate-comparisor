export const TASK_QUEUE = process.env.TEMPORAL_TASK_QUEUE || 'hotel-rate-comparator';
export const TEMPORAL_ADDRESS = process.env.TEMPORAL_ADDRESS || '127.0.0.1:7233';
export const TEMPORAL_NAMESPACE = process.env.TEMPORAL_NAMESPACE || 'default';
export const SERVER_PORT = Number(process.env.PORT || 3001);
