import { MedusaService } from "@medusajs/framework/utils";
import {
  FrisbiiConfigEntry,
  FrisbiiSession,
  FrisbiiCustomer,
  FrisbiiPaymentStatus,
} from "./models";

class FrisbiiDataModuleService extends MedusaService({
  FrisbiiConfigEntry,
  FrisbiiSession,
  FrisbiiCustomer,
  FrisbiiPaymentStatus,
}) {}

export default FrisbiiDataModuleService;
