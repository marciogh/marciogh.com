# The chat stops itself at its own monthly cap. This is the backstop: if the
# account's bill reaches the budget anyway, AWS blocks the chat from Bedrock.

variable "alert_email" {
  description = "Where budget alerts go. Set it in terraform.tfvars, which isn't committed."
  type        = string
}

import {
  to = aws_budgets_budget.monthly
  id = "639886339024:My Monthly Cost Budget"
}

resource "aws_budgets_budget" "monthly" {
  name         = "My Monthly Cost Budget"
  budget_type  = "COST"
  time_unit    = "MONTHLY"
  limit_unit   = "USD"
  limit_amount = "10"
  metrics      = ["UnblendedCost"]

  # The yearly domain renewal costs more than the budget and would switch the chat off.
  filter_expression {
    not {
      dimensions {
        key    = "SERVICE"
        values = ["Amazon Registrar"]
      }
    }
  }

  dynamic "notification" {
    for_each = [["ACTUAL", 85], ["ACTUAL", 100], ["FORECASTED", 100]]
    content {
      notification_type          = notification.value[0]
      threshold                  = notification.value[1]
      threshold_type             = "PERCENTAGE"
      comparison_operator        = "GREATER_THAN"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}

resource "aws_iam_policy" "deny_bedrock" {
  name = "marciogh-deny-bedrock"
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Deny", Action = "bedrock:*", Resource = "*" }]
  })
}

data "aws_iam_policy_document" "assume_budgets" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["budgets.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account]
    }
  }
}

resource "aws_iam_role" "budget_action" {
  name               = "marciogh-budget-action"
  assume_role_policy = data.aws_iam_policy_document.assume_budgets.json
}

data "aws_iam_policy_document" "budget_action" {
  statement {
    actions   = ["iam:AttachRolePolicy", "iam:DetachRolePolicy"]
    resources = [aws_iam_role.chat.arn]
    condition {
      test     = "ArnEquals"
      variable = "iam:PolicyARN"
      values   = [aws_iam_policy.deny_bedrock.arn]
    }
  }
}

resource "aws_iam_role_policy" "budget_action" {
  name   = "budget-action"
  role   = aws_iam_role.budget_action.id
  policy = data.aws_iam_policy_document.budget_action.json
}

resource "aws_budgets_budget_action" "stop_chat" {
  budget_name        = aws_budgets_budget.monthly.name
  action_type        = "APPLY_IAM_POLICY"
  approval_model     = "AUTOMATIC"
  notification_type  = "ACTUAL"
  execution_role_arn = aws_iam_role.budget_action.arn

  action_threshold {
    action_threshold_type  = "PERCENTAGE"
    action_threshold_value = 100
  }

  definition {
    iam_action_definition {
      policy_arn = aws_iam_policy.deny_bedrock.arn
      roles      = [aws_iam_role.chat.name]
    }
  }

  subscriber {
    address           = var.alert_email
    subscription_type = "EMAIL"
  }

  depends_on = [aws_iam_role_policy.budget_action]
}
