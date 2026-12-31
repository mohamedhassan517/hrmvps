import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center text-center">
      <div>
        <h1 className="text-4xl font-bold">404</h1>
        <p className="my-3 text-slate-500">الصفحة غير موجودة</p>
        <Link className="text-indigo-700 underline" to="/dashboard">العودة للرئيسية</Link>
      </div>
    </div>
  );
}
