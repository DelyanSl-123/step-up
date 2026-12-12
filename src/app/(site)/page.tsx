import { HomeView } from "@/components/pages/HomeView";
import { catalogAtBuild } from "@/lib/build-data";

export default async function HomePage() {
  return <HomeView initial={await catalogAtBuild()} />;
}
