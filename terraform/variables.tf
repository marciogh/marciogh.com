variable "monthly_cap_usd" {
  description = "The most the chat may spend on Bedrock each calendar month (UTC). 0 switches it off."
  type        = number
  default     = 5
}

variable "questions_per_ip_hour" {
  type    = number
  default = 50
}

variable "questions_per_ip_day" {
  type    = number
  default = 100
}

variable "questions_per_day" {
  description = "For the whole site."
  type        = number
  default     = 500
}

variable "requests_per_ip_5_minutes" {
  description = "Requests to the whole site before the firewall blocks an address."
  type        = number
  default     = 300
}

variable "max_output_tokens" {
  type    = number
  default = 1024
}

variable "model" {
  description = "Which entry of local.models answers questions."
  type        = string
  default     = "gpt-oss"

  validation {
    condition     = contains(["gpt-oss", "nova-lite", "haiku"], var.model)
    error_message = "Use gpt-oss, nova-lite or haiku. A new model also needs access in bootstrap/roles.tf."
  }
}

locals {
  # US dollars per million tokens in Sydney, from the AWS price list in December 2026.
  # The spending cap is only as accurate as these prices.
  models = {
    gpt-oss   = { id = "openai.gpt-oss-120b-1:0", input = 0.1545, output = 0.618 }
    nova-lite = { id = "amazon.nova-lite-v1:0", input = 0.063, output = 0.252 }
    # Needs Anthropic's form, the model terms and a quota increase first.
    haiku = { id = "au.anthropic.claude-haiku-5-5", input = 0.11, output = 0.55 }
  }
  model = local.models[var.model]
}
