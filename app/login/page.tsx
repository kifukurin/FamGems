import Image from "next/image";
import { appName } from "@/lib/app-name";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <Image src="/icon-192.png" alt="" width={80} height={80} className="mx-auto mb-4 rounded-3xl shadow-sm" priority />
        <h1 className="mb-2 text-center text-2xl font-semibold">{appName}</h1>
        <LoginForm />
      </div>
    </main>
  );
}
