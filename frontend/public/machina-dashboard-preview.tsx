import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MachinaDashboard } from '/src/components/MachinaDashboard';
import '/src/index.css';

// Mock telemetry data for standalone preview
const mockTelemetry = {
  totalRequests: 1284,
  totalTokens: 842_930,
  avgPowerW: 42.8,
  totalEnergyJ: 18_420,
  energyPerTokenJ: 0.019,
};

function App() {
  return (
    <MachinaDashboard
      telemetry={mockTelemetry}
      onAction={(action) => console.log('Action:', action)}
    />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);