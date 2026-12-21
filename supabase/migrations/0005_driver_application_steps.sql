-- Driver application in four steps: licence, vehicle, car documents, live selfie.
-- New columns are nullable so applications sent before this change stay valid.

alter table public.driver_applications
  add column date_of_birth      date,
  add column vehicle_make       text check (vehicle_make is null or char_length(vehicle_make) between 1 and 40),
  add column vehicle_model      text check (vehicle_model is null or char_length(vehicle_model) between 1 and 40),
  add column vehicle_color      text check (vehicle_color is null or char_length(vehicle_color) between 1 and 30),
  add column vehicle_year       smallint check (vehicle_year is null or vehicle_year between 1980 and 2100),
  add column vehicle_plate      text check (vehicle_plate is null or vehicle_plate ~ '^[A-Z0-9]{2,15}$'),
  add column vehicle_seats      smallint check (vehicle_seats is null or vehicle_seats between 1 and 8),
  add column car_front_path     text,
  add column car_back_path      text,
  add column car_interior_path  text,
  add column registration_path  text,
  add column insurance_path     text,
  add column selfie_path        text;

-- Drivers must be adults: at least 18 on the day they apply.
alter table public.driver_applications
  add constraint driver_applications_adult_check
  check (date_of_birth is null or date_of_birth <= (created_at at time zone 'utc')::date - interval '18 years');
