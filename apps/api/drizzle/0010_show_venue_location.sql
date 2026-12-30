-- UC-04, UC-22: the address or the building and floor of a show, shown as 위치 on the pamphlet (D29,
-- #163). Optional and not a publish requirement; 100 characters at most, checked by the API.
ALTER TABLE "shows" ADD COLUMN "venue_location" text;