"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Eye, EyeOff, Copy, Check, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import brandLogo from "../../../public/glowbeauty.png";
import Image from "next/image";
import { login } from "@/lib/auth-helpers";
import { isDemoMode } from "@/lib/demoApi";
import { FaSpinner } from "react-icons/fa";

const Login = () => {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm();
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedField, setCopiedField] = useState("");

  const copyText = async (text, field) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast.success(`${field} copied!`);
      setTimeout(() => setCopiedField(""), 1500);
    } catch {}
  };

  const fillDemoCredentials = () => {
    setValue("email", "admin@softx.bd");
    setValue("password", "softx1234");
    toast.success("Demo credentials filled!");
  };

  const onSubmit = async (data) => {
    setIsLoading(true);

    try {
      const result = await login(data.email, data.password);
      if (result.success) {
        toast.success("Login Successful!");
        router.push("/dashboard");
      }
    } catch (error) {
      let errorMessage = error.message || "Login failed";

      if (errorMessage.includes("Invalid email or password")) {
        errorMessage = "Invalid email or password";
      } else if (errorMessage.includes("Admin account not found")) {
        errorMessage = "No admin account found with this email";
      }

      toast.error(errorMessage || "Login Failed");
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass =
    "w-full px-4 py-2.5 border border-gray-200 rounded-xl bg-white text-sm md:text-base placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed text-[#102D50]";
  const errorClass = "mt-1.5 text-xs text-red-500 font-medium";

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md bg-white p-6 sm:p-8 rounded-xl shadow-sm border border-slate-200">
        <div className="flex flex-col items-center justify-center mb-8 space-y-4">
          <div className="flex justify-center items-center w-full">
            <Image
              src={brandLogo}
              alt="Glow Korean Beauty Logo"
              width={220}
              height={80}
              className="mx-auto object-contain"
              priority
            />
          </div>
          <div className="text-center">
            <h2 className="text-2xl font-bold text-[#102D50] mb-1">
              Admin Portal
            </h2>
            <p className="text-gray-500 text-sm">
              Sign in to manage your Glow Korean Beauty platform
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#102D50] mb-1.5">
              Email Address
            </label>
            <input
              {...register("email", {
                required: "Email is required",
                pattern: {
                  value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                  message: "Invalid email address",
                },
              })}
              type="email"
              placeholder="admin@glowkoreanbeautybd.com"
              className={inputClass}
              disabled={isLoading}
            />
            {errors.email && (
              <p className={errorClass}>{errors.email.message}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#102D50] mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                {...register("password", {
                  required: "Password is required",
                })}
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                className={inputClass + " pr-12"}
                disabled={isLoading}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-[#102D50]"
                disabled={isLoading}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {errors.password && (
              <p className={errorClass}>{errors.password.message}</p>
            )}
          </div>

          <div className="flex items-center justify-end">
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-primary hover:text-primary-hover hover:underline transition-colors"
            >
              Forgot password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="bg-primary hover:bg-primary-hover text-white w-full cursor-pointer font-semibold py-3 px-4 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <FaSpinner className="animate-spin text-white" />
                <span>Signing in...</span>
              </>
            ) : (
              "Sign In to Dashboard"
            )}
          </button>
        </form>

        {/* Demo Credentials Box — seminar demo only, never on a client store */}
        {isDemoMode() && (
        <div className="mt-6 p-4 rounded-xl bg-blue-50/80 border border-blue-200/80 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 uppercase tracking-wider">
              <KeyRound size={14} className="text-blue-600" />
              <span>Demo Admin Access</span>
            </div>
            <button
              type="button"
              onClick={fillDemoCredentials}
              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
            >
              Auto-fill
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-blue-100">
              <span className="text-slate-500">
                Email: <code className="font-mono font-semibold text-slate-800">admin@softx.bd</code>
              </span>
              <button
                type="button"
                onClick={() => copyText("admin@softx.bd", "Email")}
                className="p-1 text-blue-600 hover:bg-blue-50 rounded cursor-pointer"
                title="Copy email"
              >
                {copiedField === "Email" ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-blue-100">
              <span className="text-slate-500">
                Pass: <code className="font-mono font-semibold text-slate-800">softx1234</code>
              </span>
              <button
                type="button"
                onClick={() => copyText("softx1234", "Password")}
                className="p-1 text-blue-600 hover:bg-blue-50 rounded cursor-pointer"
                title="Copy password"
              >
                {copiedField === "Password" ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export default Login;
