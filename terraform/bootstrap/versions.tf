terraform {
  required_version = ">= 1.12"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  backend "s3" {
    bucket       = "marciogh-terraform-state"
    key          = "bootstrap/terraform.tfstate"
    region       = "ap-southeast-2"
    use_lockfile = true
  }
}

provider "aws" {
  region              = "ap-southeast-2"
  allowed_account_ids = [local.account]
}

locals {
  account = "639886339024"
  region  = "ap-southeast-2"
}
