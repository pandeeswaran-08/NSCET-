import React, { useState } from "react";
import { api, UserProfile } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Lock,
  LogIn,
  LogOut,
  Eye,
  EyeOff,
  X,
  Shield,
  UserPlus,
  User,
  Users,
} from "lucide-react";

export interface SaaSLoginCardProps {
  currentUser: UserProfile | null;
  onAuthChange: (user: UserProfile | null) => void;
  onClose?: () => void;
  isModal?: boolean;
}

export function SaaSLoginCard({
  currentUser,
  onAuthChange,
  onClose,
}: SaaSLoginCardProps) {
  const [role, setRole] = useState<"admin" | "faculty">("admin");
  const [facultyMode, setFacultyMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("pandeesh");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSignup = role === "faculty" && facultyMode === "signup";

  const switchRole = (nextRole: "admin" | "faculty") => {
    setRole(nextRole);
    setPassword("");
    if (nextRole === "admin") {
      setName("pandeesh");
    } else {
      setName("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || !password) {
      toast.error("Please enter your name and password.");
      return;
    }
    if (isSignup && password.length < 6) {
      toast.error("Password must be at least 6 characters.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = isSignup
        ? await api.signup(cleanName, password)
        : await api.login(cleanName, password, role);

      if (res.user) {
        onAuthChange(res.user);
        toast.success(
          isSignup
            ? `Faculty account created! Welcome, ${res.user.full_name}`
            : `Welcome, ${res.user.full_name}`,
        );
        if (onClose) onClose();
      }
    } catch (err: any) {
      toast.error(
        err?.message || "Authentication failed. Please check your name and password.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = () => {
    api.logout();
    onAuthChange(null);
    toast.info("Signed out successfully.");
    if (onClose) onClose();
  };

  return (
    <div className="w-full max-w-md bg-surface text-text rounded-2xl border border-v-border overflow-hidden relative shadow-2xl">
      {onClose && (
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-20 w-8 h-8 rounded-lg bg-bg-page hover:bg-bg-page text-text-muted hover:text-text flex items-center justify-center transition-colors cursor-pointer border border-v-border"
          aria-label="Close dialog"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      )}

      <div className="p-6 sm:p-8">
        {/* Eyebrow + Title */}
        <div className="mb-5">
          <div className="vantage-eyebrow mb-2">
            <span className="inline-block w-3 h-[1.5px] bg-primary rounded-full shrink-0" />
            <span>AUTHENTICATION</span>
          </div>
          <h2 className="t-title text-text">
            {currentUser
              ? "Account"
              : role === "admin"
                ? "Admin sign in"
                : isSignup
                  ? "Create faculty account"
                  : "Faculty sign in"}
            <span className="text-primary inline leading-none">.</span>
          </h2>
          <p className="t-body text-text-muted mt-1">
            {currentUser
              ? "Manage your session and account details"
              : role === "admin"
                ? "Single administrator login with Name & Password"
                : isSignup
                  ? "Register a new faculty login with Name & Password"
                  : "Faculty login with Name & Password"}
          </p>
        </div>

        {currentUser ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-v-border bg-bg-page space-y-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-white text-sm font-semibold shrink-0">
                  {currentUser.full_name
                    .split(" ")
                    .map((w) => w[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="t-body font-semibold text-text truncate">
                    {currentUser.full_name}
                  </p>
                  <p className="t-small text-text-muted capitalize">
                    {currentUser.role} account
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <div className="vantage-pill bg-primary-soft text-primary whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                  <span>{currentUser.role.toUpperCase()}</span>
                </div>
                <div className="vantage-pill bg-surface text-text-muted border border-v-border whitespace-nowrap">
                  <Shield className="w-3 h-3 text-primary shrink-0" strokeWidth={1.75} />
                  <span>ACTIVE SESSION</span>
                </div>
              </div>
            </div>

            <Button
              onClick={handleLogout}
              variant="outline"
              className="w-full h-10 gap-2 border-v-border text-text hover:bg-bg-page cursor-pointer"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
              Sign out
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Role Selector: Admin (1) vs Faculty (Multiple) */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-bg-page border border-v-border">
              <button
                type="button"
                onClick={() => switchRole("admin")}
                className={`h-9 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  role === "admin"
                    ? "bg-primary text-white shadow-xs"
                    : "text-text-muted hover:text-text"
                }`}
              >
                <Shield className="w-3.5 h-3.5" strokeWidth={1.75} />
                Admin
              </button>
              <button
                type="button"
                onClick={() => switchRole("faculty")}
                className={`h-9 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  role === "faculty"
                    ? "bg-primary text-white shadow-xs"
                    : "text-text-muted hover:text-text"
                }`}
              >
                <Users className="w-3.5 h-3.5" strokeWidth={1.75} />
                Faculty
              </button>
            </div>

            {/* Faculty Sign In / Create Account toggle */}
            {role === "faculty" && (
              <div className="flex items-center justify-between text-xs px-0.5">
                <span className="text-text-muted font-medium">
                  {isSignup ? "Already have an account?" : "New faculty member?"}
                </span>
                <button
                  type="button"
                  onClick={() => setFacultyMode(isSignup ? "login" : "signup")}
                  className="text-primary font-semibold hover:underline cursor-pointer"
                >
                  {isSignup ? "Sign in instead" : "Create faculty account"}
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-text leading-none block">
                  {role === "admin" ? "Admin name" : "Faculty name"}
                </label>
                <div className="relative">
                  <User
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <Input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={role === "admin" ? "pandeesh" : "Enter your name"}
                    className="pl-10 h-10 text-sm bg-surface border-v-border text-text placeholder:text-text-faint"
                    required
                  />
                </div>
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-text leading-none block">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <Input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      isSignup ? "Minimum 6 characters" : "Enter your password"
                    }
                    className="pl-10 pr-10 h-10 text-sm bg-surface border-v-border text-text placeholder:text-text-faint"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-faint hover:text-text cursor-pointer transition-colors p-1"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-10 gap-2 bg-primary hover:bg-primary-600 text-white text-sm font-semibold cursor-pointer inline-flex items-center justify-center leading-none shadow-xs"
              >
                {isSignup ? (
                  <UserPlus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                ) : (
                  <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                )}
                <span>
                  {isSubmitting
                    ? isSignup
                      ? "Creating account..."
                      : "Signing in..."
                    : isSignup
                      ? "Create faculty account"
                      : role === "admin"
                        ? "Sign in as Admin"
                        : "Sign in as Faculty"}
                </span>
              </Button>
            </form>
          </div>
        )}
      </div>

      <div className="px-6 sm:px-8 py-3 border-t border-v-border t-mono-xs text-text-muted flex items-center justify-between">
        <span>{role === "admin" ? "Single Admin Access" : "Multi-Faculty Access"}</span>
        <span className="font-mono">TLS 1.3</span>
      </div>
    </div>
  );
}

export function LoginModal({
  isOpen,
  onClose,
  currentUser,
  onAuthChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onAuthChange: (user: UserProfile | null) => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-sidebar-bg/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full flex items-center justify-center my-auto">
        <SaaSLoginCard
          currentUser={currentUser}
          onAuthChange={onAuthChange}
          onClose={onClose}
          isModal={true}
        />
      </div>
    </div>
  );
}
