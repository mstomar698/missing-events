import { LoginForm } from "./form";

export const metadata = { title: "Sign in · Missing Events" };

export default function LoginPage() {
  return (
    <main className="narrow">
      <h1>Missing Events</h1>
      <p>Every webhook is kept, delivered and accounted for.</p>
      <LoginForm />
    </main>
  );
}
