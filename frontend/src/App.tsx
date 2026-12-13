import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';
import LeaderboardPage from './pages/LeaderboardPage';
import ModelDetailPage from './pages/ModelDetailPage';
import ModelsPage from './pages/ModelsPage';
import ReplayPage from './pages/ReplayPage';

function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/model/:id" element={<ModelDetailPage />} />
        <Route path="/models" element={<ModelsPage />} />
        <Route path="/replay" element={<ReplayPage />} />
      </Routes>
    </Layout>
  );
}

export default App;
