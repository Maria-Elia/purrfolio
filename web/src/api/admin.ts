import { useQuery } from "@tanstack/react-query";
import { client, unwrap } from "./client";

/** Everyone with an account: the team and the adopters. */
export function usePeople() {
  return useQuery({
    queryKey: ["people"],
    queryFn: () => unwrap(client.GET("/api/users")),
  });
}
