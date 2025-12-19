"use server";

import { Client } from "dwolla-v2";

const getEnvironment = (): "production" | "sandbox" => {
  const environment = process.env.DWOLLA_ENV as string;

  switch (environment) {
    case "sandbox":
      return "sandbox";
    case "production":
      return "production";
    default:
      throw new Error(
        "Dwolla environment should either be set to `sandbox` or `production`"
      );
  }
};

const dwollaClient = new Client({
  environment: getEnvironment(),
  key: process.env.DWOLLA_KEY as string,
  secret: process.env.DWOLLA_SECRET as string,
});

// Create a Dwolla Funding Source using a Plaid Processor Token
export const createFundingSource = async (
  options: CreateFundingSourceOptions
) => {
  try {
    const res = await dwollaClient.post(
      `customers/${options.customerId}/funding-sources`,
      {
        name: options.fundingSourceName,
        plaidToken: options.plaidToken,
      }
    );

    return res.headers.get("location");
  } catch (err: any) {
    console.error("Creating a Funding Source Failed: ", err);

    if (err?.body?.code === "DuplicateResource") {
      console.log("Funding source already exists, using existing");
      return err.body?._links?.about?.href;
    }

    throw err;
  }
};

export const createOnDemandAuthorization = async () => {
  try {
    const onDemandAuthorization = await dwollaClient.post(
      "on-demand-authorizations"
    );
    return onDemandAuthorization.body._links;
  } catch (err) {
    console.error("Creating an On Demand Authorization Failed: ", err);
  }
};

export const createDwollaCustomer = async (
  newCustomer: NewDwollaCustomerParams
) => {
  try {
    const response = await dwollaClient.post("customers", newCustomer);
    const location = response.headers.get("location");

    if (!location) {
      throw new Error("Failed to get customer location from Dwolla response");
    }

    return location;
  } catch (err: any) {
    console.error("Creating a Dwolla Customer Failed: ", err);

    if (err.body?._embedded?.errors) {
      const validationErrors = err.body._embedded.errors
        .map((e: any) => `${e.path}: ${e.message}`)
        .join(", ");

      throw new Error(`Validation failed: ${validationErrors}`);
    }

    throw new Error(err.body?.message || "Failed to create Dwolla customer");
  }
};

export const createTransfer = async ({
  sourceFundingSourceUrl,
  destinationFundingSourceUrl,
  amount,
}: TransferParams) => {
  try {
    const body = {
      _links: {
        source: { href: sourceFundingSourceUrl },
        destination: { href: destinationFundingSourceUrl },
      },
      amount: { currency: "USD", value: amount },
    };

    const res = await dwollaClient.post("transfers", body);
    return res.headers.get("location");
  } catch (err) {
    console.error("Transfer fund failed: ", err);
  }
};

export const addFundingSource = async ({
  dwollaCustomerId,
  processorToken,
  bankName,
}: AddFundingSourceParams) => {
  try {
    const dwollaAuthLinks = await createOnDemandAuthorization();

    return await createFundingSource({
      customerId: dwollaCustomerId,
      fundingSourceName: bankName,
      plaidToken: processorToken,
      _links: dwollaAuthLinks,
    });
  } catch (err) {
    console.error("Transfer fund failed: ", err);
  }
};
