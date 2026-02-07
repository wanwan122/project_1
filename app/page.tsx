"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => {
        if (res.ok) router.push("/rooms");
      })
      .catch(() => {});
  }, [router]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const text = await res.text();
      setError(text || "登录失败");
      setLoading(false);
      return;
    }
    router.push("/rooms");
  };

  return (
    <div className="page">
      <div className="hero">
        <div className="hero-title">AI 狼人杀</div>
        <div className="hero-subtitle">私有房间 · AI 混合对局 · 自动主持</div>
      </div>
      <div className="card login-card">
        <h2 className="section-title">登录</h2>
        <form onSubmit={onSubmit} className="form">
          <label className="field">
            <span>用户名</span>
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="请输入用户名"
              required
            />
          </label>
          <label className="field">
            <span>密码</span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              required
            />
          </label>
          {error ? <div className="error">{error}</div> : null}
          <button className="btn primary" type="submit" disabled={loading}>
            {loading ? "登录中..." : "进入大厅"}
          </button>
        </form>
      </div>
    </div>
  );
}
