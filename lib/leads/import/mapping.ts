export const IMPORT_FIELDS = [
  "fullName",
  "firstName",
  "lastName",
  "phone",
  "alternatePhone",
  "email",
  "companyName",
  "businessName",
  "city",
  "state",
  "pincode",
  "address",
  "priority",
  "status",
  "description",
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  fullName: "Full name",
  firstName: "First name",
  lastName: "Last name",
  phone: "Phone",
  alternatePhone: "Alternate phone",
  email: "Email",
  companyName: "Company",
  businessName: "Business name",
  city: "City",
  state: "State",
  pincode: "Pincode",
  address: "Address",
  priority: "Priority",
  status: "Status",
  description: "Description",
};

const aliases: Record<ImportField, string[]> = {
  fullName: ["fullname", "name", "leadname", "customername", "contactname", "clientname", "prospectname"],
  firstName: ["firstname", "givenname"],
  lastName: ["lastname", "surname", "familyname"],
  phone: ["phone", "phonenumber", "mobile", "mobilenumber", "mobileno", "contactnumber", "contactno", "whatsapp", "whatsappnumber", "cell", "cellnumber", "telephone"],
  alternatePhone: ["alternatephone", "alternatemobile", "secondaryphone", "phone2", "mobile2"],
  email: ["email", "emailid", "emailaddress", "mail", "workemail"],
  companyName: ["company", "companyname", "organisation", "organization", "firm", "employer"],
  businessName: ["business", "businessname", "businessname", "shop", "shopname"],
  city: ["city", "town", "district"],
  state: ["state", "province", "region"],
  pincode: ["pincode", "pin", "postalcode", "zip", "zipcode"],
  address: ["address", "fulladdress", "street", "location"],
  priority: ["priority", "leadpriority"],
  status: ["status", "leadstatus", "stage"],
  description: ["description", "notes", "note", "remarks", "comments", "requirement"],
};

function normaliseHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Returns a column index per CRM field. Ambiguous duplicates use the first match. */
export function autoMapHeaders(headers: string[]): Record<ImportField, number | null> {
  const normalised = headers.map(normaliseHeader);
  const mapping = {} as Record<ImportField, number | null>;

  for (const field of IMPORT_FIELDS) {
    const fieldAliases = aliases[field];
    let index = normalised.findIndex((header) => fieldAliases.includes(header));

    if (index === -1) {
      index = normalised.findIndex((header) =>
        fieldAliases.some((alias) => header.includes(alias)),
      );
    }

    mapping[field] = index === -1 ? null : index;
  }

  return mapping;
}

export function normaliseMapping(
  value: unknown,
): Record<ImportField, number | null> {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const mapping = {} as Record<ImportField, number | null>;

  for (const field of IMPORT_FIELDS) {
    const index = input[field];
    mapping[field] =
      typeof index === "number" && Number.isInteger(index) && index >= 0
        ? index
        : null;
  }

  return mapping;
}
