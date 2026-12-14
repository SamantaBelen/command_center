import Secret from "./Secret";

export default async function Page({ params }) {
  const { token } = await params;
  return <Secret token={token} />;
}
