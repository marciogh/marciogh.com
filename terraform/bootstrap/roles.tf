# The roles the website's AWS services run as. The main stack refers to them by name.

data "aws_iam_policy_document" "assume_lambda" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# Chat Lambda

resource "aws_iam_role" "chat" {
  name               = "marciogh-chat"
  assume_role_policy = data.aws_iam_policy_document.assume_lambda.json
}

data "aws_iam_policy_document" "chat" {
  statement {
    sid       = "Limits"
    actions   = ["dynamodb:UpdateItem"]
    resources = ["arn:aws:dynamodb:${local.region}:${local.account}:table/marciogh-limits"]
  }

  statement {
    sid       = "Search"
    actions   = ["bedrock:Retrieve"]
    resources = ["arn:aws:bedrock:${local.region}:${local.account}:knowledge-base/*"]
  }

  # Only these models, so a wrong setting can't start using an expensive one.
  statement {
    sid     = "Answer"
    actions = ["bedrock:InvokeModelWithResponseStream"]
    resources = [
      "arn:aws:bedrock:${local.region}::foundation-model/openai.gpt-oss-120b-1:0",
      "arn:aws:bedrock:${local.region}::foundation-model/amazon.nova-lite-v1:0",
      "arn:aws:bedrock:${local.region}:${local.account}:inference-profile/au.anthropic.claude-haiku-5-5",
      "arn:aws:bedrock:ap-southeast-2::foundation-model/anthropic.claude-haiku-5-5",
      "arn:aws:bedrock:ap-southeast-4::foundation-model/anthropic.claude-haiku-5-5",
    ]
  }

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:${local.region}:${local.account}:log-group:/aws/lambda/marciogh-chat:*"]
  }
}

resource "aws_iam_role_policy" "chat" {
  name   = "chat"
  role   = aws_iam_role.chat.id
  policy = data.aws_iam_policy_document.chat.json
}

# Document sync Lambda

resource "aws_iam_role" "sync" {
  name               = "marciogh-sync"
  assume_role_policy = data.aws_iam_policy_document.assume_lambda.json
}

data "aws_iam_policy_document" "sync" {
  statement {
    sid       = "StartSync"
    actions   = ["bedrock:StartIngestionJob"]
    resources = ["arn:aws:bedrock:${local.region}:${local.account}:knowledge-base/*"]
  }

  statement {
    sid       = "Queue"
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = ["arn:aws:sqs:${local.region}:${local.account}:marciogh-sync"]
  }

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:${local.region}:${local.account}:log-group:/aws/lambda/marciogh-sync:*"]
  }
}

resource "aws_iam_role_policy" "sync" {
  name   = "sync"
  role   = aws_iam_role.sync.id
  policy = data.aws_iam_policy_document.sync.json
}

# Bedrock Knowledge Base

data "aws_iam_policy_document" "assume_bedrock" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["bedrock.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account]
    }
  }
}

resource "aws_iam_role" "knowledge" {
  name               = "marciogh-knowledge"
  assume_role_policy = data.aws_iam_policy_document.assume_bedrock.json
}

data "aws_iam_policy_document" "knowledge" {
  statement {
    sid       = "Embed"
    actions   = ["bedrock:InvokeModel"]
    resources = ["arn:aws:bedrock:${local.region}::foundation-model/amazon.titan-embed-text-v2:0"]
  }

  statement {
    sid       = "ReadDocuments"
    actions   = ["s3:ListBucket", "s3:GetObject"]
    resources = ["arn:aws:s3:::marciogh-knowledge", "arn:aws:s3:::marciogh-knowledge/*"]
  }

  statement {
    sid = "Vectors"
    actions = [
      "s3vectors:GetIndex",
      "s3vectors:QueryVectors",
      "s3vectors:GetVectors",
      "s3vectors:PutVectors",
      "s3vectors:DeleteVectors",
    ]
    resources = ["arn:aws:s3vectors:${local.region}:${local.account}:bucket/marciogh-vectors/index/*"]
  }
}

resource "aws_iam_role_policy" "knowledge" {
  name   = "knowledge"
  role   = aws_iam_role.knowledge.id
  policy = data.aws_iam_policy_document.knowledge.json
}
