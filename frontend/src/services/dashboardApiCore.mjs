import { PERIODS } from './dashboardModel.mjs';
export function createDashboardApi(request) {
  return {
    summary(days) {
      if (!PERIODS.includes(days)) throw Error('Invalid dashboard period.');
      return request('/fleet-analytics/summary?days=' + days);
    },
    shipments: () => request('/shipments?page=1&limit=6'),
    tracking: () => request('/tracking/overview'),
    trackingDetail(id) {
      if (
        typeof id !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)
      )
        throw Error('Invalid tracking shipment.');
      return request('/tracking/' + encodeURIComponent(id));
    },
    agentRuns: () => request('/ai/runs?page=1'),
    costs(days) {
      if (!PERIODS.includes(days)) throw Error('Invalid dashboard period.');
      return request('/cost-reports/records?days=' + days + '&page=1&category=ALL');
    },
  };
}
