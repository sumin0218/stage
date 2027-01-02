import { text } from "./messages";

// The school picker's three hidden fields (app/profile-fields.tsx), all or none (R51).
export function schoolFrom(form: FormData): { campusId: string; department: string; admissionYear: number } | undefined {
  const campusId = text(form, "schoolCampusId");
  const department = text(form, "schoolDepartment");
  const admissionYear = Number(text(form, "schoolAdmissionYear"));
  return campusId && department && Number.isInteger(admissionYear) && admissionYear > 0 ? { campusId, department, admissionYear } : undefined;
}
