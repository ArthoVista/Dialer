export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: string;
  team: string;
}

/** Placeholder identity until authentication lands in Stage 2. */
export const currentUser: CurrentUser = {
  id: "user-001",
  name: "Ananya Rao",
  email: "ananya.rao@arthovista.example",
  role: "Sales manager",
  team: "Sales A",
};
