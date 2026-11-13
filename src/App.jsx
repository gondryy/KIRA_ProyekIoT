import { useState } from "react";
import AuthForm from "./components/AuthForm";
import Dashboard from "./components/Dashboard";

export default function App() {
  const [user, setUser] = useState(null);

  const handleLogin = (userData) => {
    setUser(userData);
  };

  const handleLogout = () => {
    setUser(null);
  };

  return (
    <div>
      {!user ? (
        <AuthForm onLogin={handleLogin} />
      ) : (
        <Dashboard 
          username={user.username} 
          onLogout={handleLogout} 
        />
      )}
    </div>
  );
}