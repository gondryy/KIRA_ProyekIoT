import { useState } from "react";
import AuthForm from "./components/AuthForm";
import Dashboard from "./components/Dashboard";

export default function App() {
  const [user, setUser] = useState(() => {
    const savedUser = localStorage.getItem("kira_user");
    return savedUser ? JSON.parse(savedUser) : null;
  });

  const handleLogin = (userData) => {
    localStorage.setItem("kira_user", JSON.stringify(userData));
    setUser(userData);
  };

  const handleLogout = () => {
    localStorage.removeItem("kira_user");
    localStorage.removeItem("kira_token");
    setUser(null);
  };

  return (
    <div>
      {!user ? (
        <AuthForm onLogin={handleLogin} />
      ) : (
        <Dashboard
          user={user}
          username={user.name || user.username}
          onLogout={handleLogout}
        />
      )}
    </div>
  );
}